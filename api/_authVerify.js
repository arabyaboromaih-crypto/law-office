import fs from "fs";
import path from "path";
import crypto from "crypto";
import { isAllowedOrigin } from "./_gemini.js";

function loadFirebaseConfig() {
  const configPath = path.join(process.cwd(), "firebase-applet-config.json");
  let fileConfig = {};
  try {
    if (fs.existsSync(configPath)) {
      fileConfig = JSON.parse(fs.readFileSync(configPath, "utf8"));
    }
  } catch (err) {
    console.error("[Auth Verify Config]: Could not read firebase-applet-config.json:", err);
  }

  return {
    projectId: String(
      fileConfig?.projectId || process.env.VITE_FIREBASE_PROJECT_ID || ""
    ).trim(),
    apiKey: String(
      fileConfig?.apiKey || process.env.VITE_FIREBASE_API_KEY || ""
    ).trim(),
    firestoreDatabaseId: String(
      fileConfig?.firestoreDatabaseId ||
        process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
        "(default)"
    ).trim(),
  };
}

function decodeFirestoreRestValue(val) {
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
    const out = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreRestValue(v);
    }
    return out;
  }
  return undefined;
}

function parseFirestoreDocumentFields(fields) {
  const parsed = {};
  for (const [k, v] of Object.entries(fields || {})) {
    parsed[k] = decodeFirestoreRestValue(v);
  }
  return parsed;
}

export async function fetchFirestoreUserDocServer(userId, firebaseIdToken) {
  const { projectId, apiKey, firestoreDatabaseId } = loadFirebaseConfig();
  if (!projectId || !apiKey) {
    throw new Error("إعدادات Firebase غير مكتملة على الخادم.");
  }

  const headers = {};
  if (firebaseIdToken) {
    headers["Authorization"] = `Bearer ${firebaseIdToken}`;
  }

  const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(
    firestoreDatabaseId
  )}/documents/users/${encodeURIComponent(userId)}?key=${encodeURIComponent(apiKey)}`;

  const resp = await fetch(docUrl, { headers });
  if (resp.ok) {
    const json = await resp.json();
    return { exists: true, data: parseFirestoreDocumentFields(json?.fields) };
  }

  if (resp.status !== 404) {
    const errText = await resp.text().catch(() => "");
    throw new Error(`Firestore REST error (${resp.status}): ${errText.slice(0, 200)}`);
  }

  // Fallback: query by `id` field in case a user document's Firestore key differs from `user.id`
  const queryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(
    firestoreDatabaseId
  )}/documents:runQuery?key=${encodeURIComponent(apiKey)}`;

  const queryResp = await fetch(queryUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: "users" }],
        where: {
          fieldFilter: {
            field: { fieldPath: "id" },
            op: "EQUAL",
            value: { stringValue: userId },
          },
        },
        limit: 1,
      },
    }),
  });

  if (queryResp.ok) {
    const rows = await queryResp.json().catch(() => []);
    const matched = Array.isArray(rows) ? rows.find((r) => r?.document?.fields) : null;
    if (matched) {
      return { exists: true, data: parseFirestoreDocumentFields(matched.document.fields) };
    }
  }

  return { exists: false };
}

// Password verification helpers (matches LoginScreen keyboard & Arabic numeral normalization securely on server)
const EN_TO_AR_MAP = {
  q: "ض", w: "ص", e: "ث", r: "ق", t: "ف", y: "غ", u: "ع", i: "ه", o: "خ", p: "ح", "[": "ج", "]": "د",
  a: "ش", s: "س", d: "ي", f: "ب", g: "ل", h: "ا", j: "ت", k: "ن", l: "م", ";": "ك", "'": "ط",
  z: "ئ", x: "ء", c: "ؤ", v: "ر", b: "لا", n: "ى", m: "ة", ",": "و", ".": "ز", "/": "ظ", "`": "ذ", "\\": "\\",
  Q: "َ", W: "ً", E: "ُ", R: "ٌ", T: "لإ", Y: "إ", U: "`", I: "÷", O: "×", P: "؛", "{": "<", "}": ">",
  A: "ِ", S: "ٍ", D: "[", F: "]", G: "لأ", H: "أ", J: "ـ", K: "،", L: "/", ":": ":", "\"": "\"",
  Z: "~", X: "ْ", C: "}", V: "{", B: "لآ", N: "آ", M: "’", "<": ",", ">": ".", "?": "؟", "~": "ّ",
};

const AR_TO_EN_MAP = {
  ض: "q", ص: "w", ث: "e", ق: "r", ف: "t", غ: "y", ع: "u", ه: "i", خ: "o", ح: "p", ج: "[", د: "]",
  ش: "a", س: "s", ي: "d", ب: "f", ل: "g", ا: "h", ت: "j", ن: "k", م: "l", ك: ";", ط: "'",
  ئ: "z", ء: "x", ؤ: "c", ر: "v", ى: "n", ة: "m", و: ",", ز: ".", ظ: "/", ذ: "`", "\\": "\\",
  "َ": "Q", "ً": "W", "ُ": "E", "ٌ": "R", إ: "Y", "`": "U", "÷": "I", "×": "O", "؛": "P", "<": "{", ">": "}",
  "ِ": "A", "ٍ": "S", "[": "D", "]": "F", أ: "H", "ـ": "J", "،": "K", "/": "L", ":": ":", "\"": "\"",
  "~": "Z", "ْ": "X", "}": "C", "{": "V", آ: "N", "’": "M", "؟": "?", "ّ": "~",
};

function translateEnToArServer(str) {
  return str.split("").map((ch) => EN_TO_AR_MAP[ch] || ch).join("");
}

function translateArToEnServer(str) {
  const res = str
    .replace(/لأ/g, "G")
    .replace(/لإ/g, "T")
    .replace(/لآ/g, "B")
    .replace(/لا/g, "b");
  return res.split("").map((ch) => AR_TO_EN_MAP[ch] || ch).join("");
}

function toWesternDigitsServer(str) {
  return str.replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 1632));
}

function normalizePasswordCompareServer(str) {
  return toWesternDigitsServer(String(str || "").trim().toLowerCase())
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/[ىي]/g, "ي")
    .replace(/[\u064B-\u065F]/g, "");
}

function safeEqualStrings(a, b) {
  const bufA = Buffer.from(String(a), "utf8");
  const bufB = Buffer.from(String(b), "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyPasswordCandidate(storedPassword, enteredPassword) {
  const cleanStored = String(storedPassword || "").trim();
  const cleanEntered = String(enteredPassword || "").trim();
  if (!cleanStored || !cleanEntered) return false;

  const candidates = new Set([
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
    if (
      safeEqualStrings(candidate, cleanStored) ||
      safeEqualStrings(normalizePasswordCompareServer(candidate), normalizedStored)
    ) {
      return true;
    }
  }
  return false;
}

const passwordAttemptTracker = new Map();
const PASSWORD_RATE_WINDOW_MS = 5 * 60 * 1000;
const PASSWORD_RATE_MAX_FAILURES = 8;

export async function handleVerifyPasswordRequest(req, res) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  if (!isAllowedOrigin(req)) {
    return res.status(403).json({
      verified: false,
      error: "طلب غير مصرح به من هذا النطاق.",
      code: "FORBIDDEN_ORIGIN",
    });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const userId = String(body?.userId || "").trim();
    const enteredPassword = String(body?.enteredPassword || "");
    const firebaseIdToken = String(body?.firebaseIdToken || "").trim();

    if (!userId || !enteredPassword.trim()) {
      return res.status(400).json({
        verified: false,
        error: "يرجى إدخال كلمة المرور للمتابعة.",
        code: "MISSING_CREDENTIALS",
      });
    }

    const clientIp = String(req.ip || req.headers?.["x-forwarded-for"] || "unknown")
      .split(",")[0]
      .trim();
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

    const userData = userRecord.data;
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

    // Layer 1: If Firebase Auth ID token is provided for the SAME current user's email, verify it via Identity Toolkit
    let firebaseVerified = false;
    const { apiKey: firebaseApiKey } = loadFirebaseConfig();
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
            if (profileEmail && tokenEmail && tokenEmail === profileEmail) {
              firebaseVerified = true;
            }
          }
        }
      } catch (fbErr) {
        console.warn("[Verify Password] Firebase token lookup failed:", fbErr);
      }
    }

    // Layer 2: Verify on server against the current user's live Firestore record (never in client)
    const rawStored =
      userData?.password !== undefined && userData?.password !== null && String(userData.password).trim() !== ""
        ? String(userData.password)
        : String(userData?.phone || "");
    const storedPassword = rawStored.trim();
    const passwordMatched = storedPassword ? verifyPasswordCandidate(storedPassword, enteredPassword) : false;

    if (!firebaseVerified && !passwordMatched) {
      recordFailure();
      return res.status(401).json({
        verified: false,
        error: "كلمة المرور غير صحيحة. يرجى إدخال كلمة مرور المستخدم الحالي المسجل دخوله بشكل صحيح.",
        code: "INVALID_PASSWORD",
      });
    }

    passwordAttemptTracker.delete(rateKey);
    return res.status(200).json({
      verified: true,
      method: firebaseVerified ? "firebase_auth_and_firestore" : "firestore_auth",
      verifiedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error("[Auth Verify Password Error]:", err?.message || err);
    return res.status(500).json({
      verified: false,
      error: "تعذر الاتصال بخدمة التحقق من كلمة المرور السحابية. يرجى المحاولة مجدداً.",
      code: "AUTH_VERIFICATION_FAILED",
    });
  }
}
