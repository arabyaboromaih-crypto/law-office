import multer from "multer";
import { PutObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import {
  r2Client,
  R2_BUCKET_NAME,
  buildSafeR2Key,
  getR2FileUrl,
  getMimeFromPath,
  getR2EnvDiagnostics,
} from "./_r2.js";

export const config = {
  api: {
    bodyParser: false,
  },
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024,
  },
});

const runMulterSingle = (req, res) =>
  new Promise((resolve, reject) => {
    upload.single("file")(req, res, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });

const streamToBuffer = (stream) => {
  const chunks = [];
  return new Promise((resolve, reject) => {
    stream.on("data", (chunk) => chunks.push(chunk));
    stream.on("error", (err) => reject(err));
    stream.on("end", () => resolve(Buffer.concat(chunks)));
  });
};

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  try {
    const queryFilename = typeof req.query?.filename === "string" ? req.query.filename : "";
    const scope = typeof req.query?.scope === "string" ? req.query.scope.trim() : "";
    const recordId = typeof req.query?.recordId === "string" ? req.query.recordId.trim() : "";
    const reqContentType = String(req.headers["content-type"] || "");

    let fileBuffer;
    let originalName = queryFilename || "document.pdf";
    let contentType = "application/octet-stream";

    if (reqContentType.toLowerCase().includes("multipart/form-data")) {
      await runMulterSingle(req, res);
      if (req.file) {
        if (!queryFilename && req.file.originalname) {
          try {
            const decodedLatin1 = Buffer.from(req.file.originalname, "latin1").toString("utf8");
            originalName = decodedLatin1 && !decodedLatin1.includes("\ufffd")
              ? decodedLatin1
              : req.file.originalname;
          } catch {
            originalName = req.file.originalname;
          }
        }
        fileBuffer = req.file.buffer;
        contentType =
          req.file.mimetype ||
          getMimeFromPath(originalName) ||
          "application/octet-stream";
      }
    }

    if (!fileBuffer) {
      fileBuffer = await streamToBuffer(req);
      contentType =
        (reqContentType && !reqContentType.toLowerCase().includes("multipart/form-data")
          ? reqContentType
          : "") ||
        getMimeFromPath(originalName) ||
        "application/octet-stream";
    }

    if (!fileBuffer || fileBuffer.length === 0) {
      return res.status(400).json({ error: "No file content received" });
    }

    const fileKey = buildSafeR2Key(originalName, scope, recordId);

    console.log(
      `[R2 Upload Serverless]: Uploading "${originalName}" (${fileBuffer.length} bytes) to bucket "${R2_BUCKET_NAME}" with key "${fileKey}"...`
    );

    await r2Client.send(
      new PutObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: fileKey,
        Body: fileBuffer,
        ContentType: contentType,
      })
    );

    let verified = false;
    try {
      await r2Client.send(
        new HeadObjectCommand({
          Bucket: R2_BUCKET_NAME,
          Key: fileKey,
        })
      );
      verified = true;
    } catch (headErr) {
      console.warn("[R2 Upload Serverless Post-Check Warning]:", {
        bucket: R2_BUCKET_NAME,
        key: fileKey,
        message: headErr?.message || String(headErr),
      });
    }

    const downloadURL = getR2FileUrl(fileKey);
    console.log(`[R2 Upload Serverless Success]: ${downloadURL} (verified=${verified})`);

    return res.status(200).json({
      downloadURL,
      url: downloadURL,
      key: fileKey,
      size: fileBuffer.length,
      contentType,
      verified,
    });
  } catch (error) {
    console.error("[R2 Upload Serverless Error]:", {
      message: error?.message || String(error),
      code: error?.name || error?.Code,
      statusCode: error?.$metadata?.httpStatusCode,
      diagnostics: getR2EnvDiagnostics(),
    });
    return res
      .status(500)
      .json({ error: error?.message || "Cloudflare R2 upload failed" });
  }
}
