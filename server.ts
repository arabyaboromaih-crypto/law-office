import dotenv from "dotenv";
import express from "express";
import path from "path";
import fs from "fs";
import multer from "multer";
import { initializeApp } from "firebase/app";
import { getFirestore, doc, getDoc } from "firebase/firestore";
import { getStorage, ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { createServer as createViteServer } from "vite";
import { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { analyzeCaseWithGemini, isAllowedOrigin } from "./api/_gemini.js";

// Load environment variables from .env and .env.local without overriding platform runtime secrets
dotenv.config();
const localEnvPath = path.join(process.cwd(), ".env.local");
if (fs.existsSync(localEnvPath)) {
  dotenv.config({ path: localEnvPath, override: false });
}

// Read Firebase config safely
const configPath = path.join(process.cwd(), "firebase-applet-config.json");
let firebaseConfig: any = {};
try {
  if (fs.existsSync(configPath)) {
    firebaseConfig = JSON.parse(fs.readFileSync(configPath, "utf8"));
  }
} catch (err) {
  console.error("[Server Setup]: Could not read firebase-applet-config.json:", err);
}

// Initialize Firebase App
const firebaseApp = initializeApp(firebaseConfig);
const storageInstance = getStorage(firebaseApp);
const serverDatabaseId =
  (process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || "").trim() ||
  firebaseConfig?.firestoreDatabaseId ||
  "(default)";
const serverDb = getFirestore(firebaseApp, serverDatabaseId);

function decodeFirestoreRestValue(val: any): any {
  if (!val || typeof val !== "object") return undefined;
  if ("stringValue" in val) return val.stringValue;
  if ("booleanValue" in val) return val.booleanValue;
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("nullValue" in val) return null;
  if ("timestampValue" in val) return val.timestampValue;
  if ("arrayValue" in val) {
    const arr = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
    return arr.map(decodeFirestoreRestValue);
  }
  if ("mapValue" in val) {
    const fields = val.mapValue?.fields || {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreRestValue(v);
    }
    return out;
  }
  return undefined;
}

async function fetchFirestoreUserDocServer(
  userId: string,
  firebaseIdToken?: string
): Promise<{ exists: boolean; data?: Record<string, any> }> {
  const projectId = String(firebaseConfig?.projectId || process.env.VITE_FIREBASE_PROJECT_ID || "").trim();
  const apiKey = String(firebaseConfig?.apiKey || process.env.VITE_FIREBASE_API_KEY || "").trim();
  const dbId = String(firebaseConfig?.firestoreDatabaseId || serverDatabaseId || "(default)").trim();

  if (projectId && apiKey) {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents/users/${encodeURIComponent(userId)}?key=${encodeURIComponent(apiKey)}`;
    const headers: Record<string, string> = {};
    if (firebaseIdToken) {
      headers["Authorization"] = `Bearer ${firebaseIdToken}`;
    }
    const resp = await fetch(url, { headers });
    if (resp.status === 404) {
      return { exists: false };
    }
    if (resp.ok) {
      const json: any = await resp.json();
      const fields = json?.fields || {};
      const parsed: Record<string, any> = {};
      for (const [k, v] of Object.entries(fields)) {
        parsed[k] = decodeFirestoreRestValue(v);
      }
      return { exists: true, data: parsed };
    }
    const errText = await resp.text().catch(() => "");
    throw new Error(`Firestore REST error (${resp.status}): ${errText.slice(0, 200)}`);
  }

  const userSnap = await getDoc(doc(serverDb, "users", userId));
  if (!userSnap.exists()) {
    return { exists: false };
  }
  return { exists: true, data: userSnap.data() as Record<string, any> };
}

// Password verification helpers (matches LoginScreen keyboard & Arabic numeral normalization securely on server)
const EN_TO_AR_MAP: Record<string, string> = {
  q: "ض", w: "ص", e: "ث", r: "ق", t: "ف", y: "غ", u: "ع", i: "ه", o: "خ", p: "ح", "[": "ج", "]": "د",
  a: "ش", s: "س", d: "ي", f: "ب", g: "ل", h: "ا", j: "ت", k: "ن", l: "م", ";": "ك", "'": "ط",
  z: "ئ", x: "ء", c: "ؤ", v: "ر", b: "لا", n: "ى", m: "ة", ",": "و", ".": "ز", "/": "ظ", "`": "ذ", "\\": "\\",
  Q: "َ", W: "ً", E: "ُ", R: "ٌ", T: "لإ", Y: "إ", U: "`", I: "÷", O: "×", P: "؛", "{": "<", "}": ">",
  A: "ِ", S: "ٍ", D: "[", F: "]", G: "لأ", H: "أ", J: "ـ", K: "،", L: "/", ":": ":", "\"": "\"",
  Z: "~", X: "ْ", C: "}", V: "{", B: "لآ", N: "آ", M: "’", "<": ",", ">": ".", "?": "؟", "~": "ّ",
};
const AR_TO_EN_MAP: Record<string, string> = {
  ض: "q", ص: "w", ث: "e", ق: "r", ف: "t", غ: "y", ع: "u", ه: "i", خ: "o", ح: "p", ج: "[", د: "]",
  ش: "a", س: "s", ي: "d", ب: "f", ل: "g", ا: "h", ت: "j", ن: "k", م: "l", ك: ";", ط: "'",
  ئ: "z", ء: "x", ؤ: "c", ر: "v", ى: "n", ة: "m", و: ",", ز: ".", ظ: "/", ذ: "`", "\\": "\\",
  "َ": "Q", "ً": "W", "ُ": "E", "ٌ": "R", إ: "Y", "`": "U", "÷": "I", "×": "O", "؛": "P", "<": "{", ">": "}",
  "ِ": "A", "ٍ": "S", "[": "D", "]": "F", أ: "H", "ـ": "J", "،": "K", "/": "L", ":": ":", "\"": "\"",
  "~": "Z", "ْ": "X", "}": "C", "{": "V", آ: "N", "’": "M", "؟": "?", "ّ": "~",
};

function translateEnToArServer(str: string): string {
  return str.split("").map((ch) => EN_TO_AR_MAP[ch] || ch).join("");
}

function translateArToEnServer(str: string): string {
  const res = str.replace(/لأ/g, "G").replace(/لإ/g, "T").replace(/لآ/g, "B").replace(/لا/g, "b");
  return res.split("").map((ch) => AR_TO_EN_MAP[ch] || ch).join("");
}

function toWesternDigitsServer(str: string): string {
  return str.replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 1632));
}

function normalizePasswordCompareServer(str: string): string {
  return toWesternDigitsServer(String(str || "").trim().toLowerCase())
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/[ىي]/g, "ي")
    .replace(/[\u064B-\u065F]/g, "");
}

function verifyPasswordCandidate(storedPassword: string, enteredPassword: string): boolean {
  const cleanStored = String(storedPassword || "").trim();
  const cleanEntered = String(enteredPassword || "").trim();
  if (!cleanStored || !cleanEntered) return false;

  const candidates = new Set<string>([
    cleanEntered,
    translateArToEnServer(cleanEntered),
    translateEnToArServer(cleanEntered),
  ]);
  for (const c of Array.from(candidates)) {
    candidates.add(toWesternDigitsServer(c));
    candidates.add(c.replace(/[0-9]/g, (ch) => "٠١٢٣٤٥٦٧٨٩"[ch.charCodeAt(0) - 48]));
  }
  const normalizedStored = normalizePasswordCompareServer(cleanStored);
  for (const candidate of candidates) {
    if (candidate === cleanStored || normalizePasswordCompareServer(candidate) === normalizedStored) {
      return true;
    }
  }
  return false;
}

const passwordAttemptTracker = new Map<string, { count: number; resetAt: number }>();
const PASSWORD_RATE_WINDOW_MS = 5 * 60 * 1000;
const PASSWORD_RATE_MAX_FAILURES = 8;

// Configure Cloudflare R2 Connection
const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID || "60aba243d1a2c882097750dd21e08cec";
const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY || "9d845cb3a6d0b7152722b11b48a6bc3ce9fed59b1c5a74b124bc79b5bacbd420";
const R2_ENDPOINT = process.env.R2_ENDPOINT || "https://b4a4577efe20571572e0ffd097128138.r2.cloudflarestorage.com";
const R2_BUCKET_NAME = process.env.R2_BUCKET_NAME || "law-office-files";
const R2_PUBLIC_URL = (process.env.R2_PUBLIC_URL || "").trim().replace(/\/+$/, "");

const r2Client = new S3Client({
  region: "auto",
  endpoint: R2_ENDPOINT,
  credentials: {
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
  },
});

const getR2FileUrl = (key: string) => {
  const cleanKey = String(key || "").replace(/^\/+/, "");
  if (R2_PUBLIC_URL) {
    return `${R2_PUBLIC_URL}/${cleanKey}`;
  }
  const urlObj = new URL(R2_ENDPOINT);
  return `https://${R2_BUCKET_NAME}.${urlObj.hostname}/${cleanKey}`;
};

const safeDecodeUri = (value: string) => {
  let out = String(value || "").trim();
  for (let i = 0; i < 2; i++) {
    if (out.includes("%")) {
      try {
        const decoded = decodeURIComponent(out);
        if (decoded === out) break;
        out = decoded;
      } catch {
        break;
      }
    }
  }
  return out;
};

const isR2StorageReference = (rawUrlOrKey: string) => {
  const val = safeDecodeUri(rawUrlOrKey);
  if (!val) return false;
  if (
    val.includes("cloudflarestorage.com") ||
    val.includes(R2_BUCKET_NAME) ||
    (R2_PUBLIC_URL && val.startsWith(R2_PUBLIC_URL))
  ) {
    return true;
  }
  if (!val.startsWith("http://") && !val.startsWith("https://") && !val.startsWith("blob:") && !val.startsWith("data:")) {
    return val.startsWith("uploads/") || val.startsWith("/uploads/");
  }
  return false;
};

const extractR2KeyFromUrlOrPath = (rawUrlOrKey: string) => {
  let candidate = safeDecodeUri(rawUrlOrKey);
  if (!candidate) return "";
  if (candidate.startsWith("/api/proxy")) {
    try {
      const proxyUrl = new URL(candidate, "http://localhost");
      const inner = proxyUrl.searchParams.get("url");
      if (inner) candidate = safeDecodeUri(inner);
    } catch {}
  }
  let key = "";
  if (candidate.startsWith("http://") || candidate.startsWith("https://")) {
    try {
      const urlObj = new URL(candidate);
      key = safeDecodeUri(urlObj.pathname.replace(/^\/+/, ""));
    } catch {
      key = candidate.replace(/^\/+/, "");
    }
  } else {
    key = candidate.split("?")[0].replace(/^\/+/, "");
  }
  if (key.startsWith(`${R2_BUCKET_NAME}/`)) {
    key = key.substring(R2_BUCKET_NAME.length + 1);
  }
  return key.replace(/^\/+/, "");
};

const getR2EnvDiagnostics = () => ({
  hasAccessKeyEnv: Boolean(process.env.R2_ACCESS_KEY_ID),
  hasSecretKeyEnv: Boolean(process.env.R2_SECRET_ACCESS_KEY),
  hasEndpointEnv: Boolean(process.env.R2_ENDPOINT),
  hasBucketEnv: Boolean(process.env.R2_BUCKET_NAME),
  hasPublicUrlEnv: Boolean(process.env.R2_PUBLIC_URL),
  bucketName: R2_BUCKET_NAME,
});

// Configure multer for file uploads (in-memory storage)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB limit
  },
});

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  app.set("trust proxy", true);

  // Support large case JSON payloads (up to 10mb) cleanly without 413 HTML errors
  app.use(express.json({ limit: "10mb" }));
  app.use(express.urlencoded({ limit: "10mb", extended: true }));

  // Ensure JSON parser / payload limit errors always return structured JSON instead of HTML
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err && req.path.startsWith("/api/")) {
      const statusCode = Number(err.status || err.statusCode) || 400;
      const isTooLarge = err.type === "entity.too.large" || statusCode === 413;
      return res.status(statusCode).json({
        error: isTooLarge
          ? "حجم بيانات القضية المرسلة للتحليل كبير جداً. يرجى المحاولة بعد تقليل المرفقات الضخمة."
          : "صيغة البيانات المرسلة إلى الخادم غير صالحة.",
        code: isTooLarge ? "PAYLOAD_TOO_LARGE" : "INVALID_JSON_PAYLOAD",
      });
    }
    return next(err);
  });

  // Secure User Password Verification Endpoint (Firebase Auth / Firestore users verification)
  app.post("/api/auth/verify-password", async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    if (!isAllowedOrigin(req)) {
      return res.status(403).json({
        verified: false,
        error: "طلب غير مصرح به من هذا النطاق.",
        code: "FORBIDDEN_ORIGIN",
      });
    }

    try {
      const userId = String(req.body?.userId || "").trim();
      const enteredPassword = String(req.body?.enteredPassword || "");
      const firebaseIdToken = String(req.body?.firebaseIdToken || "").trim();

      if (!userId || !enteredPassword.trim()) {
        return res.status(400).json({
          verified: false,
          error: "يرجى إدخال كلمة المرور للمتابعة.",
          code: "MISSING_CREDENTIALS",
        });
      }

      const clientIp = String(req.ip || req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
      const rateKey = `${clientIp}:${userId}`;
      const now = Date.now();
      const entry = passwordAttemptTracker.get(rateKey);
      if (entry && entry.resetAt > now && entry.count >= PASSWORD_RATE_MAX_FAILURES) {
        return res.status(429).json({
          verified: false,
          error: "تم تجاوز الحد المسموح لمحاولات إدخال كلمة المرور. يرجى الانتظار 5 دقائق ثم المحاولة مرة أخرى.",
          code: "TOO_MANY_ATTEMPTS",
        });
      }

      const recordFailure = () => {
        const cur = passwordAttemptTracker.get(rateKey);
        if (!cur || cur.resetAt <= now) {
          passwordAttemptTracker.set(rateKey, { count: 1, resetAt: now + PASSWORD_RATE_WINDOW_MS });
        } else {
          cur.count += 1;
          passwordAttemptTracker.set(rateKey, cur);
        }
      };

      const userRecord = await fetchFirestoreUserDocServer(userId, firebaseIdToken || undefined);
      if (!userRecord.exists) {
        recordFailure();
        return res.status(404).json({
          verified: false,
          error: "تعذر العثور على سجل المستخدم الحالي في قاعدة البيانات السحابية.",
          code: "USER_NOT_FOUND",
        });
      }

      const userData = userRecord.data as any;
      if (userData?.status === "suspended" || userData?.status === "terminated") {
        return res.status(403).json({
          verified: false,
          error: "حساب المستخدم غير نشط أو موقوف حالياً.",
          code: "ACCOUNT_INACTIVE",
        });
      }

      if (userData?.role !== "admin" && userData?.permissions?.deleteSession === false) {
        return res.status(403).json({
          verified: false,
          error: "لا تملك صلاحية حذف الجلسات وفق صلاحيات حسابك.",
          code: "PERMISSION_DENIED",
        });
      }

      // Layer 1: If Firebase Auth ID token is provided (e.g., from Firebase reauthenticateWithCredential), verify it with Firebase Identity Toolkit
      let firebaseVerified = false;
      const firebaseApiKey = String(process.env.VITE_FIREBASE_API_KEY || firebaseConfig?.apiKey || "").trim();
      if (firebaseIdToken && firebaseApiKey) {
        try {
          const lookupResp = await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ idToken: firebaseIdToken }),
            }
          );
          if (lookupResp.ok) {
            const lookupJson = await lookupResp.json();
            const matchedAccount = Array.isArray(lookupJson?.users) ? lookupJson.users[0] : null;
            if (matchedAccount && matchedAccount.localId) {
              const tokenEmail = String(matchedAccount.email || "").trim().toLowerCase();
              const profileEmail = String(userData?.email || "").trim().toLowerCase();
              if (!profileEmail || !tokenEmail || tokenEmail === profileEmail) {
                firebaseVerified = true;
              }
            }
          }
        } catch (fbErr) {
          console.warn("[Verify Password] Firebase token lookup failed:", fbErr);
        }
      }

      // Layer 2: Verify against live authoritative password stored in Firestore users/{userId}
      const storedPassword = String(userData?.password || userData?.phone || "").trim();
      const passwordMatched = storedPassword ? verifyPasswordCandidate(storedPassword, enteredPassword) : false;

      if (!firebaseVerified && !passwordMatched) {
        recordFailure();
        return res.status(401).json({
          verified: false,
          error: "كلمة المرور غير صحيحة. لا يمكن إتمام حذف الجلسة إلا بعد التحقق الفعلي من كلمة مرور المستخدم الحالي.",
          code: "INVALID_PASSWORD",
        });
      }

      passwordAttemptTracker.delete(rateKey);
      return res.status(200).json({
        verified: true,
        method: firebaseVerified ? "firebase_auth_and_firestore" : "firestore_auth",
        verifiedAt: new Date().toISOString(),
      });
    } catch (err: any) {
      console.error("[Auth Verify Password Error]:", err?.message || err);
      return res.status(500).json({
        verified: false,
        error: "تعذر الاتصال بخدمة التحقق من كلمة المرور السحابية. يرجى المحاولة مجدداً.",
        code: "AUTH_VERIFICATION_FAILED",
      });
    }
  });

  // Smart Case File Gemini Assistant Endpoint
  app.post("/api/gemini/analyze", async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    if (!isAllowedOrigin(req)) {
      return res.status(403).json({
        error: "طلب غير مصرح به من هذا النطاق.",
        code: "FORBIDDEN_ORIGIN",
      });
    }

    try {
      const { action, caseData, query } = req.body || {};
      const result = await analyzeCaseWithGemini({ action, caseData, query });
      return res.status(200).json(result);
    } catch (err: any) {
      const statusCode = Number(err?.statusCode) || 500;
      const code = err?.errorCode || "GEMINI_SERVER_ERROR";
      console.error(`[Gemini Endpoint Error] status=${statusCode} code=${code}:`, err?.message || err);
      return res.status(statusCode).json({
        error: err?.message || "حدث خطأ أثناء الاتصال بخدمات Gemini للتحليل القانوني.",
        code,
      });
    }
  });

  // Endpoint to generate presigned upload URLs for Cloudflare R2
  app.get("/api/presign", async (req, res) => {
    try {
      const filename = req.query.filename as string;
      const contentType = req.query.contentType as string;
      const scope = String(req.query.scope || "").trim();
      const rawRecordId = String(req.query.recordId || "").replace(/[^a-zA-Z0-9_-]/g, "");

      if (!filename) {
        return res.status(400).json({ error: "Missing filename parameter" });
      }

      const ext = path.extname(filename || "").toLowerCase();
      const rawBase = path.basename(filename || "document", ext);
      const cleanBase = rawBase.replace(/[^a-zA-Z0-9_-]/g, "_").replace(/^_+|_+$/g, "") || "document";
      const cleanExt = ext.replace(/[^a-zA-Z0-9.]/g, "");
      const finalName = `${cleanBase}${cleanExt}`;
      const fileKey =
        scope === "requests_notices" && rawRecordId
          ? `uploads/requests_notices/${rawRecordId}/${Date.now()}_${finalName}`
          : scope === "service_tickets" && rawRecordId
          ? `uploads/service_tickets/${rawRecordId}/${Date.now()}_${finalName}`
          : `uploads/${Date.now()}_${finalName}`;

      const command = new PutObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: fileKey,
        ContentType: contentType || "application/octet-stream",
      });

      // Generate a signed URL for uploading (valid for 1 hour)
      const uploadUrl = await getSignedUrl(r2Client, command, { expiresIn: 3600 });
      const downloadURL = getR2FileUrl(fileKey);

      console.log(`[Express R2 Presign Success]: Generated URL for key ${fileKey}`);
      return res.json({ uploadUrl, downloadURL, key: fileKey });
    } catch (err: any) {
      console.error("[Server Presign Error]:", {
        message: err?.message || String(err),
        diagnostics: getR2EnvDiagnostics(),
      });
      return res.status(500).json({ error: err.message || "Failed to generate presigned URL" });
    }
  });

  // 1. Upload proxy endpoint (Uploads from server to Cloudflare R2)
  app.post("/api/upload", upload.single("file"), async (req, res) => {
    try {
      const queryFilename = req.query.filename as string;
      const scope = String(req.query.scope || "").trim();
      const rawRecordId = String(req.query.recordId || "").replace(/[^a-zA-Z0-9_-]/g, "");

      const buildSafeFileKey = (originalName: string) => {
        const ext = path.extname(originalName || "").toLowerCase();
        const rawBase = path.basename(originalName || "document", ext);
        const cleanBase = rawBase.replace(/[^a-zA-Z0-9_-]/g, "_").replace(/^_+|_+$/g, "");
        const safeBase = cleanBase || "document";
        const cleanExt = ext.replace(/[^a-zA-Z0-9.]/g, "");
        const finalName = `${safeBase}${cleanExt}`;
        if (scope === "requests_notices" && rawRecordId) {
          return `uploads/requests_notices/${rawRecordId}/${Date.now()}_${finalName}`;
        }
        if (scope === "service_tickets" && rawRecordId) {
          return `uploads/service_tickets/${rawRecordId}/${Date.now()}_${finalName}`;
        }
        return `uploads/${Date.now()}_${finalName}`;
      };

      const streamToBuffer = (stream: any): Promise<Buffer> => {
        const chunks: any[] = [];
        return new Promise((resolve, reject) => {
          stream.on("data", (chunk: any) => chunks.push(chunk));
          stream.on("error", (err: any) => reject(err));
          stream.on("end", () => resolve(Buffer.concat(chunks)));
        });
      };

      // Case A: Multer file upload (form-data) - check req.file first so query filename never conflicts
      const file = req.file;
      if (file) {
        let originalName = queryFilename || file.originalname || "document";
        if (!queryFilename && file.originalname) {
          try {
            const decodedLatin1 = Buffer.from(file.originalname, "latin1").toString("utf8");
            if (decodedLatin1 && !decodedLatin1.includes("\ufffd")) {
              originalName = decodedLatin1;
            }
          } catch (_) {}
        }

        const fileKey = buildSafeFileKey(originalName);
        const contentType = file.mimetype || "application/octet-stream";

        console.log(`[Express R2 Upload]: Uploading multipart file "${originalName}" (${file.buffer.length} bytes) to bucket "${R2_BUCKET_NAME}" with key "${fileKey}"...`);
        await r2Client.send(new PutObjectCommand({
          Bucket: R2_BUCKET_NAME,
          Key: fileKey,
          Body: file.buffer,
          ContentType: contentType,
        }));

        const downloadURL = getR2FileUrl(fileKey);
        let verified = false;
        try {
          await r2Client.send(new HeadObjectCommand({ Bucket: R2_BUCKET_NAME, Key: fileKey }));
          verified = true;
        } catch (headErr: any) {
          console.warn("[Express R2 Post-Upload HeadObject Warning]:", {
            bucket: R2_BUCKET_NAME,
            key: fileKey,
            message: headErr?.message || String(headErr),
          });
        }
        console.log(`[Express R2 Upload Success]: ${downloadURL} (verified=${verified})`);
        return res.json({
          downloadURL,
          url: downloadURL,
          key: fileKey,
          size: file.buffer.length,
          contentType,
          verified,
        });
      }

      // Case B: Raw body upload (direct fetch with file in body)
      if (queryFilename) {
        console.log(`[Express R2 Upload]: Reading raw stream for "${queryFilename}"...`);
        const fileBuffer = await streamToBuffer(req);
        const fileKey = buildSafeFileKey(queryFilename);
        const contentType = req.headers["content-type"] || "application/octet-stream";

        console.log(`[Express R2 Upload]: Uploading raw buffer (${fileBuffer.length} bytes) to bucket "${R2_BUCKET_NAME}" with key "${fileKey}"...`);
        await r2Client.send(new PutObjectCommand({
          Bucket: R2_BUCKET_NAME,
          Key: fileKey,
          Body: fileBuffer,
          ContentType: contentType,
        }));

        const downloadURL = getR2FileUrl(fileKey);
        let verified = false;
        try {
          await r2Client.send(new HeadObjectCommand({ Bucket: R2_BUCKET_NAME, Key: fileKey }));
          verified = true;
        } catch (headErr: any) {
          console.warn("[Express R2 Post-Upload HeadObject Warning]:", {
            bucket: R2_BUCKET_NAME,
            key: fileKey,
            message: headErr?.message || String(headErr),
          });
        }
        console.log(`[Express R2 Upload Success]: ${downloadURL} (verified=${verified})`);
        return res.json({
          downloadURL,
          url: downloadURL,
          key: fileKey,
          size: fileBuffer.length,
          contentType,
          verified,
        });
      }

      return res.status(400).json({ error: "No file uploaded" });
    } catch (err: any) {
      console.error("[Server Upload Error]:", {
        message: err?.message || String(err),
        code: err?.name || err?.Code,
        statusCode: err?.$metadata?.httpStatusCode,
        diagnostics: getR2EnvDiagnostics(),
      });
      res.status(500).json({ error: err.message || "Failed to upload to Cloudflare R2" });
    }
  });

  // 1.5 Verify stored R2 file existence & integrity via HeadObjectCommand
  const handleVerifyR2 = async (req: express.Request, res: express.Response) => {
    const rawKey = (req.method === "POST" ? req.body?.key : req.query.key) as string;
    const rawUrl = (req.method === "POST" ? req.body?.url : req.query.url) as string;
    const resolvedKey = extractR2KeyFromUrlOrPath(rawKey || rawUrl || "");

    if (!resolvedKey) {
      return res.status(200).json({
        exists: false,
        accessible: false,
        key: "",
        downloadURL: rawUrl || "",
        statusCode: 400,
        errorCode: "MISSING_KEY",
        reason: "لم يتم تمرير مسار أو رابط صالح للملف للتحقق منه.",
      });
    }

    try {
      const head = await r2Client.send(
        new HeadObjectCommand({
          Bucket: R2_BUCKET_NAME,
          Key: resolvedKey,
        })
      );
      const contentType = String(head.ContentType || "");
      const contentLength = typeof head.ContentLength === "number" ? head.ContentLength : undefined;
      const isMultipartCorrupted = contentType.toLowerCase().startsWith("multipart/form-data");
      const isEmptyObject = contentLength === 0;

      if (isMultipartCorrupted) {
        console.warn("[Express R2 Verify Warning]: Object stored with multipart/form-data body:", {
          bucket: R2_BUCKET_NAME,
          key: resolvedKey,
          contentType,
          contentLength,
        });
      }

      return res.status(200).json({
        exists: true,
        accessible: !isMultipartCorrupted && !isEmptyObject,
        key: resolvedKey,
        downloadURL: getR2FileUrl(resolvedKey),
        contentType,
        contentLength,
        isMultipartCorrupted,
        isEmptyObject,
        statusCode: 200,
        errorCode: isMultipartCorrupted
          ? "CORRUPTED_MULTIPART_BODY"
          : isEmptyObject
          ? "EMPTY_OBJECT"
          : undefined,
        reason: isMultipartCorrupted
          ? "تم حفظ الملف سابقاً بتغليف multipart غير صالح، يُرجى إعادة رفعه لضمان فتحه بشكل سليم."
          : isEmptyObject
          ? "حجم الملف المحفوظ في السحابة صفر بايت."
          : undefined,
      });
    } catch (err: any) {
      const statusCode = err?.$metadata?.httpStatusCode || 500;
      const errorCode = err?.name || err?.Code || "R2_HEAD_ERROR";
      console.error("[Express R2 HeadObject Verification Failed]:", {
        bucket: R2_BUCKET_NAME,
        key: resolvedKey,
        statusCode,
        errorCode,
        message: err?.message || String(err),
        diagnostics: getR2EnvDiagnostics(),
      });

      const isNotFound = statusCode === 404 || errorCode === "NotFound" || errorCode === "NoSuchKey";
      const isForbidden = statusCode === 403 || errorCode === "AccessDenied" || errorCode === "Forbidden";

      return res.status(200).json({
        exists: false,
        accessible: false,
        key: resolvedKey,
        downloadURL: rawUrl || getR2FileUrl(resolvedKey),
        statusCode,
        errorCode,
        reason: isNotFound
          ? "الملف غير موجود في المسار المسجل داخل Cloudflare R2."
          : isForbidden
          ? "تعذر الوصول إلى الملف في Cloudflare R2 بسبب صلاحيات المفاتيح أو إعدادات الربط."
          : `تعذر التحقق من الملف عبر خادم التخزين السحابي (${err?.message || errorCode}).`,
      });
    }
  };
  app.get("/api/verify", handleVerifyR2);
  app.post("/api/verify", handleVerifyR2);

  // 1.6 Delete stored R2 object cleanly via DeleteObjectCommand
  const handleDeleteR2 = async (req: express.Request, res: express.Response) => {
    const rawKey = String(req.body?.key || req.query?.key || "").trim();
    const rawUrl = String(req.body?.url || req.query?.url || "").trim();
    const rawCandidate = rawKey || rawUrl;

    if (!rawCandidate || (!isR2StorageReference(rawCandidate) && !rawKey)) {
      return res.status(200).json({
        deleted: false,
        skipped: true,
        key: "",
        reason: "لا يوجد مسار Cloudflare R2 صالح للحذف.",
      });
    }

    const resolvedKey = extractR2KeyFromUrlOrPath(rawKey || rawUrl);
    if (!resolvedKey || resolvedKey.startsWith("blob:") || resolvedKey.startsWith("data:")) {
      return res.status(200).json({
        deleted: false,
        skipped: true,
        key: "",
        reason: "المسار محلي أو غير قابل للحذف من التخزين السحابي.",
      });
    }

    try {
      await r2Client.send(
        new DeleteObjectCommand({
          Bucket: R2_BUCKET_NAME,
          Key: resolvedKey,
        })
      );
      console.log(`[Express R2 Delete Success]: bucket=${R2_BUCKET_NAME} key=${resolvedKey}`);
      return res.status(200).json({
        deleted: true,
        skipped: false,
        key: resolvedKey,
      });
    } catch (err: any) {
      const statusCode = err?.$metadata?.httpStatusCode || 500;
      const errorCode = err?.name || err?.Code || "R2_DELETE_ERROR";
      const isNotFound = statusCode === 404 || errorCode === "NotFound" || errorCode === "NoSuchKey";

      if (isNotFound) {
        return res.status(200).json({
          deleted: true,
          alreadyMissing: true,
          skipped: false,
          key: resolvedKey,
        });
      }

      console.error("[Express R2 Delete Failed]:", {
        bucket: R2_BUCKET_NAME,
        key: resolvedKey,
        statusCode,
        errorCode,
        message: err?.message || String(err),
      });

      return res.status(statusCode >= 400 ? statusCode : 500).json({
        deleted: false,
        skipped: false,
        key: resolvedKey,
        errorCode,
        reason: err?.message || "تعذر حذف الملف من Cloudflare R2.",
      });
    }
  };
  app.post("/api/delete", handleDeleteR2);
  app.delete("/api/delete", handleDeleteR2);

  // 2. Download/View proxy endpoint (Bypasses local ISP blocks and handles secure Cloudflare R2/Firebase storage)
  app.options("/api/proxy", (_req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "*");
    res.status(200).end();
  });

  app.get("/api/proxy", async (req, res) => {
    const fileUrl = req.query.url as string;
    if (!fileUrl) {
      return res.status(400).send("Missing url parameter");
    }

    try {
      const decodedUrl = safeDecodeUri(fileUrl);

      // Helper to detect content type from extension
      const getMimeFromPath = (pathOrUrl: string): string | null => {
        const clean = pathOrUrl.split("?")[0].toLowerCase();
        if (clean.endsWith(".pdf")) return "application/pdf";
        if (clean.endsWith(".png")) return "image/png";
        if (clean.endsWith(".jpg") || clean.endsWith(".jpeg")) return "image/jpeg";
        if (clean.endsWith(".webp")) return "image/webp";
        if (clean.endsWith(".gif")) return "image/gif";
        if (clean.endsWith(".bmp")) return "image/bmp";
        if (clean.endsWith(".svg")) return "image/svg+xml";
        if (clean.endsWith(".doc")) return "application/msword";
        if (clean.endsWith(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        if (clean.endsWith(".xls")) return "application/vnd.ms-excel";
        if (clean.endsWith(".xlsx")) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
        if (clean.endsWith(".ppt")) return "application/vnd.ms-powerpoint";
        if (clean.endsWith(".pptx")) return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
        if (clean.endsWith(".zip")) return "application/zip";
        if (clean.endsWith(".rar")) return "application/x-rar-compressed";
        if (clean.endsWith(".txt")) return "text/plain; charset=utf-8";
        return null;
      };

      const buildContentDisposition = (isDownload: boolean, filename: string) => {
        const asciiFallback = filename.replace(/[^\x20-\x7E]/g, "_").replace(/["\\;]/g, "_") || "document";
        const utf8Encoded = encodeURIComponent(filename);
        return isDownload
          ? `attachment; filename="${asciiFallback}"; filename*=UTF-8''${utf8Encoded}`
          : `inline; filename="${asciiFallback}"; filename*=UTF-8''${utf8Encoded}`;
      };
      
      // Case A: Firebase Storage URL (Stream directly)
      if (decodedUrl.startsWith("https://firebasestorage.googleapis.com")) {
        console.log(`[Server Proxy]: Fetching and streaming Firebase Storage URL: ${decodedUrl}`);
        const response = await fetch(decodedUrl);
        if (!response.ok) {
          return res.status(response.status).send("Failed to fetch file from Storage");
        }

        const detectedType = getMimeFromPath(decodedUrl) || response.headers.get("content-type") || "application/octet-stream";
        res.setHeader("Content-Type", detectedType);
        const contentLength = response.headers.get("content-length");
        if (contentLength) {
          res.setHeader("Content-Length", contentLength);
        }
        const isDownload = req.query.download === "1" || req.query.download === "true";
        const queryFilename = (req.query.filename as string) || path.basename(decodedUrl.split("?")[0]) || "document";
        res.setHeader("Content-Disposition", buildContentDisposition(isDownload, queryFilename));
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "*");
        res.setHeader("Cache-Control", "public, max-age=86400");

        if (req.method === "HEAD") {
          return res.status(200).end();
        }
        const arrayBuffer = await response.arrayBuffer();
        return res.send(Buffer.from(arrayBuffer));
      } 
      
      // Case B: Cloudflare R2 URL or relative R2 storage key
      if (isR2StorageReference(decodedUrl)) {
        const key = extractR2KeyFromUrlOrPath(decodedUrl);
        console.log(`[Server Proxy]: ${req.method} Cloudflare R2 key "${key}"`);
        try {
          const isDownload = req.query.download === "1" || req.query.download === "true";
          const queryFilename = (req.query.filename as string) || path.basename(key) || "document";

          if (req.method === "HEAD") {
            const headResponse = await r2Client.send(
              new HeadObjectCommand({
                Bucket: R2_BUCKET_NAME,
                Key: key,
              })
            );
            const rawCt = String(headResponse.ContentType || "");
            const safeCt = rawCt.toLowerCase().startsWith("multipart/form-data") ? null : rawCt;
            const detectedType = getMimeFromPath(key) || getMimeFromPath(queryFilename) || safeCt || "application/octet-stream";

            res.setHeader("Content-Type", detectedType);
            if (headResponse.ContentLength !== undefined) {
              res.setHeader("Content-Length", String(headResponse.ContentLength));
            }
            res.setHeader("Content-Disposition", buildContentDisposition(isDownload, queryFilename));
            res.setHeader("Access-Control-Allow-Origin", "*");
            res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
            res.setHeader("Access-Control-Allow-Headers", "*");
            res.setHeader("Cache-Control", "public, max-age=86400");
            return res.status(200).end();
          }

          const command = new GetObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: key,
          });

          const r2Response = await r2Client.send(command);
          const rawCt = String(r2Response.ContentType || "");
          const safeCt = rawCt.toLowerCase().startsWith("multipart/form-data") ? null : rawCt;
          const detectedType = getMimeFromPath(key) || getMimeFromPath(queryFilename) || safeCt || "application/octet-stream";
          
          res.setHeader("Content-Type", detectedType);
          if (r2Response.ContentLength !== undefined) {
            res.setHeader("Content-Length", r2Response.ContentLength);
          }
          res.setHeader("Content-Disposition", buildContentDisposition(isDownload, queryFilename));
          res.setHeader("Access-Control-Allow-Origin", "*");
          res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
          res.setHeader("Access-Control-Allow-Headers", "*");
          res.setHeader("Cache-Control", "public, max-age=86400");

          const stream = r2Response.Body as any;
          if (stream) {
            if (typeof stream.transformToByteArray === "function") {
              const bytes = await stream.transformToByteArray();
              return res.send(Buffer.from(bytes));
            } else if (typeof stream.pipe === "function") {
              return stream.pipe(res);
            }
          }
          return res.status(404).send("File body is empty or unavailable");
        } catch (r2Err: any) {
          const statusCode = r2Err?.$metadata?.httpStatusCode || 500;
          const errCode = r2Err?.name || r2Err?.Code || "R2Error";
          console.error("[Server Proxy R2 Error]:", {
            method: req.method,
            bucket: R2_BUCKET_NAME,
            key,
            statusCode,
            errCode,
            message: r2Err?.message || String(r2Err),
            diagnostics: getR2EnvDiagnostics(),
          });
          if (decodedUrl.startsWith("http")) {
            try {
              const fallbackResp = await fetch(decodedUrl, {
                method: req.method === "HEAD" ? "HEAD" : "GET",
              });
              if (fallbackResp.ok) {
                const detectedType = getMimeFromPath(decodedUrl) || fallbackResp.headers.get("content-type") || "application/octet-stream";
                const isDownload = req.query.download === "1" || req.query.download === "true";
                const queryFilename = (req.query.filename as string) || "document";
                res.setHeader("Content-Type", detectedType);
                res.setHeader("Content-Disposition", buildContentDisposition(isDownload, queryFilename));
                res.setHeader("Access-Control-Allow-Origin", "*");
                res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
                res.setHeader("Access-Control-Allow-Headers", "*");
                res.setHeader("Cache-Control", "public, max-age=86400");
                if (req.method === "HEAD") {
                  return res.status(200).end();
                }
                const ab = await fallbackResp.arrayBuffer();
                return res.send(Buffer.from(ab));
              }
            } catch {}
          }
          const outStatus = statusCode === 404 || errCode === "NoSuchKey" || errCode === "NotFound" ? 404 : statusCode === 403 || errCode === "AccessDenied" ? 403 : 500;
          return res.status(outStatus).send(`Failed to stream from R2: ${r2Err?.message || errCode}`);
        }
      }

      // Case C: Any HTTP/HTTPS storage URL (Stream directly using standard fetch)
      if (decodedUrl.startsWith("http")) {
        console.log(`[Server Proxy]: ${req.method} URL: ${decodedUrl}`);
        const response = await fetch(decodedUrl, {
          method: req.method === "HEAD" ? "HEAD" : "GET",
        });
        if (!response.ok) {
          return res.status(response.status).send("Failed to fetch file from storage");
        }

        const isDownload = req.query.download === "1" || req.query.download === "true";
        const queryFilename = (req.query.filename as string) || path.basename(decodedUrl.split("?")[0]) || "document";
        const detectedType =
          getMimeFromPath(decodedUrl) ||
          getMimeFromPath(queryFilename) ||
          response.headers.get("content-type") ||
          "application/octet-stream";

        res.setHeader("Content-Type", detectedType);
        const contentLength = response.headers.get("content-length");
        if (contentLength) {
          res.setHeader("Content-Length", contentLength);
        }
        res.setHeader("Content-Disposition", buildContentDisposition(isDownload, queryFilename));
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "*");
        res.setHeader("Cache-Control", "public, max-age=86400");

        if (req.method === "HEAD") {
          return res.status(200).end();
        }
        const arrayBuffer = await response.arrayBuffer();
        return res.send(Buffer.from(arrayBuffer));
      }

      return res.status(400).send("Invalid URL domain");
    } catch (err: any) {
      console.error("[Server Proxy Error]:", err);
      res.status(500).send(err.message || "Proxy failed");
    }
  });

  // Health check API
  app.get("/api/health", (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    const now = new Date();
    res.json({
      status: "ok",
      iso: now.toISOString(),
      epochMs: now.getTime(),
    });
  });

  // Serve static public assets directly (pdf-viewer, sample.pdf, pdf.js, etc.)
  app.use(express.static(path.join(process.cwd(), "public")));

  // Vite development middleware vs. static build folder serving
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { 
        middlewareMode: true,
        hmr: false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
