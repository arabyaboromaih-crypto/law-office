import express from "express";
import path from "path";
import fs from "fs";
import multer from "multer";
import { initializeApp } from "firebase/app";
import { getStorage, ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { createServer as createViteServer } from "vite";
import { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { GoogleGenAI } from "@google/genai";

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

let aiClient: GoogleGenAI | null = null;
function getGenAI() {
  if (!aiClient) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) {
      throw new Error("GEMINI_API_KEY_MISSING");
    }
    aiClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        }
      }
    });
  }
  return aiClient;
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Support JSON request bodies
  app.use(express.json());

  // Smart Case File Gemini Assistant Endpoint
  app.post("/api/gemini/analyze", async (req, res) => {
    try {
      const { action, caseData, query } = req.body;
      if (!caseData) {
        return res.status(400).json({ error: "بيانات القضية مطلوبة" });
      }

      let ai;
      try {
        ai = getGenAI();
      } catch (e: any) {
        return res.status(500).json({ 
          error: "⚠️ لم يتم تكوين مفتاح الذكاء الاصطناعي (GEMINI_API_KEY) في خادم التطبيق السحابي. يرجى إضافته من لوحة التحكم في الإعدادات أولاً." 
        });
      }

      let prompt = "";
      if (action === "summarize") {
        prompt = `أنت محامٍ ومستشار قانوني مصري خبير بجميع أنواع التقاضي والدعاوى. 
يرجى قراءة وتحليل بيانات القضية التالية الممثلة بتنسيق JSON:
${JSON.stringify(caseData, null, 2)}

المطلوب: تقديم "ملخص قانوني تنفيذي وشامل" للقضية باللغة العربية بأسلوب قانوني بليغ ومحترف. 
يجب أن يشمل الملخص:
1. الموقف الحالي للقضية وأطرافها (الموكل والخصوم والصفات).
2. المحكمة المختصة والدائرة وسجل الجلسات (قرارات الجلسات السابقة ومواعيد الجلسات القادمة).
3. تحليل سريع للشق المالي (الأتعاب، المدفوع، المتبقي).
4. نصيحة عملية للمحامي عما يجب القيام به في الجلسة القادمة أو الخطوة الإجرائية اللاحقة.
رتب إجابتك باستخدام عناوين ونقاط واضحة ومنسقة بـ Markdown بشكل جذاب.`;
      } else if (action === "strategy") {
        prompt = `أنت مستشار قانوني ومخطط استراتيجي بارع للمحاكم المصرية.
اقرأ بيانات القضية التالية بعناية:
${JSON.stringify(caseData, null, 2)}

المطلوب: بناء "خطة دفاع واستراتيجية قانونية ذكية" لهذه القضية باللغة العربية.
يجب أن تشمل:
1. نقاط القوة القانونية والمستندات الداعمة لموقف الموكل.
2. الثغرات أو نقاط الضعف المتوقعة أو دفوع الخصم وكيفية الرد عليها وتفاديها.
3. الدفوع القانونية والمواد الدستورية أو القانونية المقترح التمسك بها (مثلاً: دفوع شكلية أو موضوعية تليق بنوع القضية ومرحلتها).
4. قائمة بالمستندات الإضافية المطلوب استخراجها أو إعدادها لتدعيم الملف القضائي.
نسّق الإجابة بـ Markdown بشكل احترافي ومنظم جداً ومريح للعين.`;
      } else if (action === "chat") {
        prompt = `أنت المساعد القانوني الذكي لمؤسسة رميح للمحاماة، مدمج داخل "ملف القضية الذكي" لمساعدة المحامين في القضية.
إليك بيانات القضية الحالية للرجوع إليها:
${JSON.stringify(caseData, null, 2)}

المحامي يوجه إليك السؤال أو الطلب التالي:
"${query}"

المطلوب: الإجابة على استفسار المحامي بكل دقة ومهنية قانونية بالاعتماد التام على تفاصيل القضية والقواعد القانونية المصرية المتبعة. إذا كان السؤال عن مستندات أو مبالغ أو جلسات، استخرج الإجابة بدقة من بيانات القضية. رتب الإجابة ونسقها بـ Markdown.`;
      } else {
        return res.status(400).json({ error: "الإجراء المطلوب غير مدعوم" });
      }

      let responseText = "";
      let apiSuccess = false;

      // Try a sequence of models to bypass specific model quotas
      const modelsToTry = ["gemini-3.5-flash", "gemini-2.5-flash", "gemini-1.5-flash"];
      
      for (const modelName of modelsToTry) {
        try {
          console.log(`[Gemini API]: Attempting to generate content using model: ${modelName}`);
          const response = await ai.models.generateContent({
            model: modelName,
            contents: prompt
          });
          if (response && response.text) {
            responseText = response.text;
            apiSuccess = true;
            console.log(`[Gemini API]: Generation successful using model: ${modelName}`);
            break;
          }
        } catch (modelErr: any) {
          console.warn(`[Gemini API Warning]: Model ${modelName} failed or quota exceeded:`, modelErr.message || modelErr);
        }
      }

      if (!apiSuccess) {
        console.log("[Gemini API Fallback]: All Gemini models failed or quota exceeded. Activating local smart legal parser...");
        responseText = generateLocalLegalFallback(action, caseData, query);
      }

      return res.json({ response: responseText });
    } catch (err: any) {
      console.error("[Gemini API Error]:", err);
      return res.status(500).json({ error: err.message || "حدث خطأ أثناء معالجة الطلب بالذكاء الاصطناعي" });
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

function generateLocalLegalFallback(action: string, caseData: any, query: string = ""): string {
  const clientName = caseData.clientName || "غير محدد";
  const opponentName = caseData.opponent?.name || "غير محدد";
  const opponentLawyer = caseData.opponent?.lawyer || "غير محدد";
  const court = caseData.court || "غير محدد";
  const circuit = caseData.circuit || "غير محدد";
  const degree = caseData.degree || "أول درجة";
  const type = caseData.type || "غير محدد";
  const subject = caseData.subject || "غير محدد";
  const nextHearingDate = caseData.nextHearingDate || "لم يحدد بعد";
  const nextHearingTime = caseData.nextHearingTime || "";
  const totalFees = caseData.totalFees || 0;
  const paidFees = caseData.paidFees || 0;
  const remainingFees = caseData.remainingFees || 0;
  const officeFileNo = caseData.officeFileNo || "غير مسجل";

  if (action === "summarize") {
    let typeSpecificAdvice = "";
    if (type.includes("جنائي") || type.includes("جنح")) {
      typeSpecificAdvice = `*   **الشق الجنائي والنيابة العامة:** الدعوى تتبع القضاء الجنائي/الجنح. يتعين مراجعة المحاضر الرسمية، واستخراج شهادات من واقع الجدول بقرار النيابة إن وجد، والتحضير لتقديم مذكرات الدفاع الشفوية والمكتوبة وتفنيد أقوال الشهود أو محاضر الضبط والتحري.`;
    } else if (type.includes("مدني") || type.includes("تجاري") || type.includes("إيجارات")) {
      typeSpecificAdvice = `*   **الشق المدني والتعاقدي:** يتعين مراجعة العقود والالتزامات المتبادلة بين الأطراف، وتجهيز حوافظ مستندات مرتبة لإثبات الإخلال أو الوفاء بالالتزامات، والتحضير للمطالبة بالتعويضات أو الإحالة للخبراء عند اللزوم.`;
    } else if (type.includes("أحوال")) {
      typeSpecificAdvice = `*   **مسائل الأسرة والأحوال شخصية:** مراجعة إعلانات الخصم، وتجهيز وثائق الحالة المدنية والشهود لإثبات الدفوع الشرعية والقانونية، وضمان مراجعة قرارات مكتب التسوية والنيابة المختصة بحسب الأحوال.`;
    } else {
      typeSpecificAdvice = `*   **الإجراءات الموضوعية:** التأكد من إعداد مذكرات الدفاع بدقة وتنسيق حوافظ المستندات وإرفاقها بملف الدعوى وتجهيز إيصالات الإعلان بالطلبات العارضة أو الإدخال القانوني لضمان سلامة الشكل والموضوع.`;
    }

    return `### 📋 ملخص قانوني تنفيذي للملف القضائي
> **💡 تنبيه الخبير الاحتياطي:** تم تفعيل محرك التحليل الذاتي الذكي للمكتب لضمان استمرارية العمل لعدم توفر اتصال بالشبكة السحابية للذكاء الاصطناعي حالياً.

#### 1️⃣ التوصيف القانوني وأطراف النزاع
*   **اسم الموكل (الصفة الحالية):** ${clientName}
*   **اسم الخصم (صفة الخصم):** ${opponentName}
*   **محامي الخصم:** ${opponentLawyer}
*   **نوع وموضوع الدعوى:** ${type} - ${subject}
*   **درجة التقاضي الحالية:** ${degree} (رقم الملف بالمكتب: ${officeFileNo})

#### 2️⃣ الهيئة القضائية وجدول الجلسات
*   **المحكمة المختصة:** ${court}
*   **الدائرة القضائية:** دائرة ${circuit}
*   **الجلسة القادمة:** ${nextHearingDate} ${nextHearingTime ? `الساعة ${nextHearingTime}` : ""}
*   **الوضع الإجرائي الحالي:** ${caseData.status || "قيد التداول"}

#### 3️⃣ الموقف المالي للملف
*   **إجمالي الأتعاب المتفق عليها:** ${totalFees.toLocaleString()} ج.م
*   **المبلغ المسدد حالياً:** ${paidFees.toLocaleString()} ج.م
*   **المتبقي المستحق:** ${remainingFees.toLocaleString()} ج.م (${remainingFees === 0 ? "ملف مسدد بالكامل" : "يستوجب تحصيل المتبقي"})

---

#### 4️⃣ التوصيات الإجرائية والنصائح العملية للجلسة القادمة
${typeSpecificAdvice}
*   **متابعة الجلسات:** يوصى السكرتير الإداري أو المحامي المتابع بتجهيز أصل توكيل الموكل، ومتابعة القرار الصادر في الجلسة السابقة لضمان تنفيذه قبل حلول تاريخ الجلسة القادمة (${nextHearingDate}).
*   **المستندات الحالية:** يحتوي الملف على عدد (${caseData.files?.length || 0}) من المستندات والملفات المرفوعة. يرجى التأكد من طباعة وتجهيز النسخ الورقية لتقديمها في حافظة رسمية للهيئة الموقرة.`;
  }

  if (action === "strategy") {
    let strategyAdvice = "";
    if (degree === "نقض") {
      strategyAdvice = `*   **الطعن أمام محكمة النقض العليا:**
    1. التركيز التام على "العيوب القانونية" في حكم محكمة الاستئناف (الخطأ في تطبيق القانون، البطلان الجوهري، القصور في التسبيب).
    2. محكمة النقض محكمة قانون وليست محكمة موضوع، لذا يمنع إثارة دفوع موضوعية جديدة لم تُعرض على محكمة الاستئناف.
    3. إيداع مذكرة أسباب الطعن في الميعاد القانوني موقعة من محامٍ مقبول أمام محكمة النقض.`;
    } else if (degree === "استئناف") {
      strategyAdvice = `*   **خطة مرحلة الاستئناف:**
    1. نقد أسباب حكم أول درجة وتفنيدها نقطة تلو الأخرى بالدليل القانوني والواقعي.
    2. التمسك بطلب إحالة الدعوى للتحقيق أو الخبراء لتدارك ما فات حكم أول درجة من قصور أو فساد في الاستدلال.
    3. تقديم مستندات جديدة حاسمة لتغيير وجه الحق في الدعوى مسموح بها قانوناً في هذه المرحلة لطلب إلغاء الحكم المستأنف والطلبات مجدداً.`;
    } else {
      strategyAdvice = `*   **خطة مرحلة أول درجة (التأسيس):**
    1. **الدفوع الشكلية أولاً:** إثارة الدفوع المتعلقة بالنظام العام (مثال: عدم الاختصاص الولائي أو القيمي، بطلان الإعلان) قبل الدخول في الموضوع.
    2. **تثبيت الموقف الموضوعي:** تقديم حوافظ المستندات والمستندات الكتابية الرسمية التي تثبت مبررات الطلبات بشكل قاطع.
    3. **طلب الإحالة للتحقيق أو ندب خبير:** إذا تطلبت القضية فحصاً فنيّاً أو هندسياً أو مالياً لإثبات الحق، للتمهيد لصدور حكم تمهيدي يصب في صالح الموكل.`;
    }

    return `### 🎯 الاستراتيجية القانونية وخطة الدفاع للملف القضائي
> **💡 تنبيه الخبير الاحتياطي:** تم تفعيل محرك الاستراتيجية الذاتي للمكتب لضمان استمرارية العمل لعدم توفر اتصال بالشبكة السحابية للذكاء الاصطناعي حالياً.

#### 1️⃣ أهداف استراتيجية الدفاع لموقف الموكل [${clientName}]
*   **الهدف الرئيسي:** تأمين مصالح الموكل ضد ادعاءات الخصم [${opponentName}] وتحقيق مكاسب قانونية بناءً على موضوع الدعوى: *${subject}*.
*   **نقاط القوة الداعمة في الملف:**
    *   اكتمال بيانات ومستندات القضية المودعة في الأرشيف الإلكتروني للمكتب (يحتوي الملف على ${caseData.files?.length || 0} مستندات).
    *   وضوح موضوع النزاع وتثبيت المحكمة المختصة: **${court}** ودائرة انعقادها: **دائرة ${circuit}**.

#### 2️⃣ الدفوع وخطة العمل القانونية طبقاً لدرجة التقاضي (${degree})
${strategyAdvice}

---

#### 3️⃣ قائمة الإجراءات والمستندات المطلوبة فوراً
*   **استخراج شهادات رسمية:** مراجعة المحاضر الإدارية المرتبطة بالخصومة إن وجدت.
*   **إعلان الخصوم:** التأكد من تمام الإعلانات القانونية وصحة تدوين الصفات والعناوين لتلافي بطلان الإجراءات.
*   **إعداد مذكرة الدفاع المكتوبة:** ينصح بإرفاق مسودة مذكرة الدفاع بملف القضية ومراجعتها مع المحامي المسؤول قبل الجلسة بـ 48 ساعة على الأقل.`;
  }

  // action === "chat"
  const qClean = query.toLowerCase();
  let chatResponse = "";

  if (qClean.includes("مال") || qClean.includes("فلوس") || qClean.includes("سداد") || qClean.includes("أتعاب") || qClean.includes("حساب")) {
    chatResponse = `**الموقف المالي الدقيق للملف القضائي:**
*   **إجمالي الأتعاب المتفق عليها:** ${totalFees.toLocaleString()} ج.م
*   **المسدد منها حتى الآن:** ${paidFees.toLocaleString()} ج.م
*   **المتبقي في ذمة الموكل:** ${remainingFees.toLocaleString()} ج.م
${remainingFees > 0 ? `*⚠️ يوصى السكرتير بالتواصل مع الموكل لتنسيق جدولة أو دفع المبلغ المتبقي المستحق وهو **${remainingFees.toLocaleString()} ج.م**.` : "*✅ الموقف المالي مستقر تماماً والملف مسدد بالكامل.*"}`;
  } else if (qClean.includes("جلس") || qClean.includes("تاريخ") || qClean.includes("موعد") || qClean.includes("وقت")) {
    chatResponse = `**جدول ومواعيد جلسات القضية:**
*   **تاريخ الجلسة القادمة المقررة:** ${nextHearingDate}
*   **وقت الانعقاد المقدر:** ${nextHearingTime ? `الساعة ${nextHearingTime}` : "صباحاً أثناء انعقاد الرول الكلي للدائرة"}
*   **المحكمة المختصة:** ${court}
*   **رقم الدائرة القضائية:** دائرة ${circuit}
*   **الحالة الحالية المقيدة بالدعوى:** ${caseData.status || "قيد المتابعة والتداول"}`;
  } else if (qClean.includes("محكم") || qClean.includes("دائر") || qClean.includes("قاض") || qClean.includes("مكان")) {
    chatResponse = `**تفاصيل الهيئة القضائية ومقرها:**
*   **درجة التقاضي والجهة:** ${degree} - ${court}
*   **رقم الدائرة الحالية:** دائرة ${circuit}
*   **موضوع ومجال التخصص:** قضية ${type} في موضوع: ${subject}
*   **مقر الانعقاد التفصيلي:** ${caseData.venueFirstInstance || caseData.venueSecondInstance || "مقر المحكمة الرئيسي"}`;
  } else if (qClean.includes("ملف") || qClean.includes("مستند") || qClean.includes("ورق") || qClean.includes("ملفات")) {
    chatResponse = `**ملخص المستندات المودعة بالأرشيف للملف الحالي:**
*   **إجمالي الملفات المرفوعة:** ${caseData.files?.length || 0} ملف(ات) إلكتروني.
${caseData.files && caseData.files.length > 0 ? caseData.files.map((f: any, idx: number) => `  ${idx + 1}. **${f.name}** (${f.category || "عام"}) - تاريخ الرفع: ${f.uploadDate || "غير متوفر"}`).join("\n") : "*⚠️ لا توجد ملفات مرفوعة إلكترونياً على هذا الملف حتى الآن. يمكنك استخدام مدير الرفع المتعدد لإرفاق المستندات والعقود لتوثيق القضية.*"}`;
  } else {
    chatResponse = `مرحباً بك زميلي المستشار. كوني المساعد القانوني الاحتياطي لمؤسسة رميح للمحاماة، يسعدني الإجابة على استفسارك بخصوص القضية الحالية لـ **الموكل: ${clientName}** ضد **الخصم: ${opponentName}** في موضوع: *${subject}*.

إليك موجز تفاصيل القضية للإجابة على سؤالك:
*   **المحكمة والدائرة:** ${court} - دائرة ${circuit}
*   **تاريخ الجلسة القادمة:** ${nextHearingDate} (${caseData.status || "قيد التداول"})
*   **الموقف المالي:** إجمالي الأتعاب ${totalFees.toLocaleString()} ج.م، المسدد ${paidFees.toLocaleString()} ج.م، المتبقي ${remainingFees.toLocaleString()} ج.م.

إذا كنت ترغب في استعلام محدد عن التواريخ، الرسوم، الخصوم أو المستندات، يرجى كتابة سؤالك بوضوح وسأقوم بفرز وتحليل بيانات القضية الدقيقة فوراً ومساعدتك بالدفاع الاستراتيجي!`;
  }

  return `### 💬 المساعد القانوني الذكي (الوضع الاحتياطي الفوري)
> **💡 تنبيه الخبير الاحتياطي:** تم تفعيل محرك الردود التلقائي للمكتب لضمان استمرارية الرد الفوري لعدم توفر اتصال بالشبكة السحابية للذكاء الاصطناعي حالياً.

${chatResponse}`;
}
