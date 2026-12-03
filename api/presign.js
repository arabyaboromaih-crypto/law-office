import { PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  r2Client,
  R2_BUCKET_NAME,
  buildSafeR2Key,
  getR2FileUrl,
  getR2EnvDiagnostics,
} from "./_r2.js";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  try {
    const filename = typeof req.query?.filename === "string" ? req.query.filename : "";
    const contentType = typeof req.query?.contentType === "string" ? req.query.contentType : "";
    const scope = typeof req.query?.scope === "string" ? req.query.scope.trim() : "";
    const recordId = typeof req.query?.recordId === "string" ? req.query.recordId.trim() : "";

    if (!filename) {
      return res.status(400).json({ error: "Missing filename parameter" });
    }

    const fileKey = buildSafeR2Key(filename, scope, recordId);

    const command = new PutObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: fileKey,
      ContentType: contentType || "application/octet-stream",
    });

    const uploadUrl = await getSignedUrl(r2Client, command, { expiresIn: 3600 });
    const downloadURL = getR2FileUrl(fileKey);

    console.log(`[R2 Presign Success]: Generated URL for key ${fileKey}`);
    return res.status(200).json({ uploadUrl, downloadURL, key: fileKey });
  } catch (error) {
    console.error("[R2 Presign Error]:", {
      message: error?.message || String(error),
      diagnostics: getR2EnvDiagnostics(),
    });
    return res.status(500).json({ error: error?.message || "Presign URL generation failed" });
  }
}
