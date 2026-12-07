import path from "path";
import { S3Client, HeadObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";

export const R2_ACCESS_KEY_ID =
  process.env.R2_ACCESS_KEY_ID || "60aba243d1a2c882097750dd21e08cec";
export const R2_SECRET_ACCESS_KEY =
  process.env.R2_SECRET_ACCESS_KEY ||
  "9d845cb3a6d0b7152722b11b48a6bc3ce9fed59b1c5a74b124bc79b5bacbd420";
export const R2_ENDPOINT =
  process.env.R2_ENDPOINT ||
  "https://b4a4577efe20571572e0ffd097128138.r2.cloudflarestorage.com";
export const R2_BUCKET_NAME =
  process.env.R2_BUCKET_NAME || "law-office-files";
export const R2_PUBLIC_URL = (process.env.R2_PUBLIC_URL || "").trim().replace(/\/+$/, "");

export function getR2EnvDiagnostics() {
  return {
    hasAccessKeyEnv: Boolean(process.env.R2_ACCESS_KEY_ID),
    hasSecretKeyEnv: Boolean(process.env.R2_SECRET_ACCESS_KEY),
    hasEndpointEnv: Boolean(process.env.R2_ENDPOINT),
    hasBucketEnv: Boolean(process.env.R2_BUCKET_NAME),
    hasPublicUrlEnv: Boolean(process.env.R2_PUBLIC_URL),
    bucketName: R2_BUCKET_NAME,
    endpointHost: (() => {
      try {
        return new URL(R2_ENDPOINT).hostname;
      } catch {
        return "invalid-endpoint";
      }
    })(),
  };
}

export const r2Client = new S3Client({
  region: "auto",
  endpoint: R2_ENDPOINT,
  credentials: {
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
  },
});

export function buildSafeR2Key(
  originalName,
  scope = "",
  recordId = ""
) {
  const ext = path.extname(originalName || "").toLowerCase();
  const rawBase = path.basename(originalName || "document", ext);
  const cleanBase = rawBase
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .replace(/^_+|_+$/g, "");
  const safeBase = cleanBase || "document";
  const cleanExt = ext.replace(/[^a-zA-Z0-9.]/g, "");
  const finalName = `${safeBase}${cleanExt}`;
  const cleanScope = String(scope || "").trim();
  const cleanRecordId = String(recordId || "").replace(/[^a-zA-Z0-9_-]/g, "");

  if (cleanScope === "requests_notices" && cleanRecordId) {
    return `uploads/requests_notices/${cleanRecordId}/${Date.now()}_${finalName}`;
  }
  return `uploads/${Date.now()}_${finalName}`;
}

export function getR2FileUrl(key) {
  const cleanKey = String(key || "").replace(/^\/+/, "");
  if (R2_PUBLIC_URL) {
    return `${R2_PUBLIC_URL}/${cleanKey}`;
  }
  const urlObj = new URL(R2_ENDPOINT);
  return `https://${R2_BUCKET_NAME}.${urlObj.hostname}/${cleanKey}`;
}

export function safeDecodeUri(value) {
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
}

export function isR2StorageReference(rawUrlOrKey) {
  const val = safeDecodeUri(rawUrlOrKey);
  if (!val) return false;
  if (
    val.includes("cloudflarestorage.com") ||
    val.includes(R2_BUCKET_NAME) ||
    (R2_PUBLIC_URL && val.startsWith(R2_PUBLIC_URL))
  ) {
    return true;
  }
  // Relative bucket key (e.g. uploads/requests_notices/...)
  if (!val.startsWith("http://") && !val.startsWith("https://") && !val.startsWith("blob:") && !val.startsWith("data:")) {
    return val.startsWith("uploads/") || val.startsWith("/uploads/");
  }
  return false;
}

export function extractR2KeyFromUrlOrPath(rawUrlOrKey) {
  let candidate = safeDecodeUri(rawUrlOrKey);
  if (!candidate) return "";

  // Unwrap /api/proxy?url=... if accidentally passed
  if (candidate.startsWith("/api/proxy")) {
    try {
      const proxyUrl = new URL(candidate, "http://localhost");
      const inner = proxyUrl.searchParams.get("url");
      if (inner) candidate = safeDecodeUri(inner);
    } catch {
      // Ignore parse failure
    }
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
}

export function getMimeFromPath(pathOrUrl) {
  const clean = String(pathOrUrl || "").split("?")[0].toLowerCase();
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
}

export function buildContentDisposition(isDownload, filename) {
  const safeName = String(filename || "document");
  const asciiFallback =
    safeName.replace(/[^\x20-\x7E]/g, "_").replace(/["\\;]/g, "_") || "document";
  const utf8Encoded = encodeURIComponent(safeName);
  return isDownload
    ? `attachment; filename="${asciiFallback}"; filename*=UTF-8''${utf8Encoded}`
    : `inline; filename="${asciiFallback}"; filename*=UTF-8''${utf8Encoded}`;
}

export async function verifyR2Object({ key, url }) {
  const resolvedKey = extractR2KeyFromUrlOrPath(key || url || "");
  if (!resolvedKey) {
    return {
      exists: false,
      accessible: false,
      key: "",
      downloadURL: url || "",
      statusCode: 400,
      errorCode: "MISSING_KEY",
      reason: "لم يتم تمرير مسار أو رابط صالح للملف للتحقق منه.",
      diagnostics: getR2EnvDiagnostics(),
    };
  }

  try {
    const head = await r2Client.send(
      new HeadObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: resolvedKey,
      })
    );

    const contentType = String(head.ContentType || "");
    const contentLength =
      typeof head.ContentLength === "number" ? head.ContentLength : undefined;
    const isMultipartCorrupted = contentType.toLowerCase().startsWith("multipart/form-data");
    const isEmptyObject = contentLength === 0;

    if (isMultipartCorrupted) {
      console.warn("[R2 Verify Warning]: Object stored with multipart/form-data body:", {
        bucket: R2_BUCKET_NAME,
        key: resolvedKey,
        contentType,
        contentLength,
      });
    }

    return {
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
    };
  } catch (err) {
    const statusCode = err?.$metadata?.httpStatusCode || 500;
    const errorCode = err?.name || err?.Code || "R2_HEAD_ERROR";
    const diagnostics = getR2EnvDiagnostics();

    console.error("[R2 HeadObject Verification Failed]:", {
      bucket: R2_BUCKET_NAME,
      key: resolvedKey,
      statusCode,
      errorCode,
      message: err?.message || String(err),
      diagnostics,
    });

    const isNotFound =
      statusCode === 404 || errorCode === "NotFound" || errorCode === "NoSuchKey";
    const isForbidden =
      statusCode === 403 || errorCode === "AccessDenied" || errorCode === "Forbidden";

    return {
      exists: false,
      accessible: false,
      key: resolvedKey,
      downloadURL: url || getR2FileUrl(resolvedKey),
      statusCode,
      errorCode,
      reason: isNotFound
        ? "الملف غير موجود في المسار المسجل داخل Cloudflare R2."
        : isForbidden
        ? "تعذر الوصول إلى الملف في Cloudflare R2 بسبب صلاحيات المفاتيح أو إعدادات الربط."
        : `تعذر التحقق من الملف عبر خادم التخزين السحابي (${err?.message || errorCode}).`,
    };
  }
}

export async function deleteR2Object({ key, url }) {
  const rawCandidate = String(key || url || "").trim();
  if (!rawCandidate || (!isR2StorageReference(rawCandidate) && !key)) {
    return {
      deleted: false,
      skipped: true,
      key: "",
      statusCode: 200,
      reason: "لا يوجد مسار Cloudflare R2 صالح للحذف.",
    };
  }

  const resolvedKey = extractR2KeyFromUrlOrPath(key || url || "");
  if (!resolvedKey || resolvedKey.startsWith("blob:") || resolvedKey.startsWith("data:")) {
    return {
      deleted: false,
      skipped: true,
      key: "",
      statusCode: 200,
      reason: "المسار محلي أو غير قابل للحذف من التخزين السحابي.",
    };
  }

  try {
    await r2Client.send(
      new DeleteObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: resolvedKey,
      })
    );
    return {
      deleted: true,
      skipped: false,
      key: resolvedKey,
      statusCode: 200,
    };
  } catch (err) {
    const statusCode = err?.$metadata?.httpStatusCode || 500;
    const errorCode = err?.name || err?.Code || "R2_DELETE_ERROR";
    const isNotFound =
      statusCode === 404 || errorCode === "NotFound" || errorCode === "NoSuchKey";

    if (isNotFound) {
      return {
        deleted: true,
        alreadyMissing: true,
        skipped: false,
        key: resolvedKey,
        statusCode: 200,
      };
    }

    console.error("[R2 DeleteObject Failed]:", {
      bucket: R2_BUCKET_NAME,
      key: resolvedKey,
      statusCode,
      errorCode,
      message: err?.message || String(err),
    });

    return {
      deleted: false,
      skipped: false,
      key: resolvedKey,
      statusCode,
      errorCode,
      reason: err?.message || "تعذر حذف الملف من Cloudflare R2.",
    };
  }
}
