import path from "path";
import { HeadObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import {
  r2Client,
  R2_BUCKET_NAME,
  safeDecodeUri,
  isR2StorageReference,
  extractR2KeyFromUrlOrPath,
  getMimeFromPath,
  buildContentDisposition,
  getR2EnvDiagnostics,
} from "./_r2.js";

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "*");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  const fileUrl = typeof req.query?.url === "string" ? req.query.url : "";
  if (!fileUrl) {
    return res.status(400).send("Missing url parameter");
  }

  try {
    const decodedUrl = safeDecodeUri(fileUrl);
    const isHead = req.method === "HEAD";
    const isDownload = req.query.download === "1" || req.query.download === "true";

    // Case A: Firebase Storage URL
    if (decodedUrl.startsWith("https://firebasestorage.googleapis.com")) {
      const response = await fetch(decodedUrl, {
        method: isHead ? "HEAD" : "GET",
      });
      if (!response.ok) {
        return res.status(response.status).send("Failed to fetch file from Storage");
      }

      const queryFilename =
        (typeof req.query.filename === "string" && req.query.filename) ||
        path.basename(decodedUrl.split("?")[0]) ||
        "document";
      const detectedType =
        getMimeFromPath(decodedUrl) ||
        getMimeFromPath(queryFilename) ||
        response.headers.get("content-type") ||
        "application/octet-stream";

      res.setHeader("Content-Type", detectedType);
      const contentLength = response.headers.get("content-length");
      if (contentLength) res.setHeader("Content-Length", contentLength);
      res.setHeader("Content-Disposition", buildContentDisposition(isDownload, queryFilename));
      res.setHeader("Cache-Control", "public, max-age=86400");

      if (isHead) return res.status(200).end();
      const arrayBuffer = await response.arrayBuffer();
      return res.send(Buffer.from(arrayBuffer));
    }

    // Case B: Cloudflare R2 URL or relative R2 bucket key
    if (isR2StorageReference(decodedUrl)) {
      const key = extractR2KeyFromUrlOrPath(decodedUrl);
      const queryFilename =
        (typeof req.query.filename === "string" && req.query.filename) ||
        path.basename(key) ||
        "document";

      try {
        if (isHead) {
          const headResp = await r2Client.send(
            new HeadObjectCommand({
              Bucket: R2_BUCKET_NAME,
              Key: key,
            })
          );
          const rawCt = String(headResp.ContentType || "");
          const safeCt = rawCt.toLowerCase().startsWith("multipart/form-data")
            ? null
            : rawCt;
          const detectedType =
            getMimeFromPath(key) ||
            getMimeFromPath(queryFilename) ||
            safeCt ||
            "application/octet-stream";

          res.setHeader("Content-Type", detectedType);
          if (headResp.ContentLength !== undefined) {
            res.setHeader("Content-Length", String(headResp.ContentLength));
          }
          res.setHeader("Content-Disposition", buildContentDisposition(isDownload, queryFilename));
          res.setHeader("Cache-Control", "public, max-age=86400");
          return res.status(200).end();
        }

        const r2Response = await r2Client.send(
          new GetObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: key,
          })
        );
        const rawCt = String(r2Response.ContentType || "");
        const safeCt = rawCt.toLowerCase().startsWith("multipart/form-data")
          ? null
          : rawCt;
        const detectedType =
          getMimeFromPath(key) ||
          getMimeFromPath(queryFilename) ||
          safeCt ||
          "application/octet-stream";

        res.setHeader("Content-Type", detectedType);
        if (r2Response.ContentLength !== undefined) {
          res.setHeader("Content-Length", String(r2Response.ContentLength));
        }
        res.setHeader("Content-Disposition", buildContentDisposition(isDownload, queryFilename));
        res.setHeader("Cache-Control", "public, max-age=86400");

        const stream = r2Response.Body;
        if (stream) {
          if (typeof stream.transformToByteArray === "function") {
            const bytes = await stream.transformToByteArray();
            return res.send(Buffer.from(bytes));
          }
          if (typeof stream.pipe === "function") {
            return stream.pipe(res);
          }
        }
        return res.status(404).send("File body is empty or unavailable");
      } catch (r2Err) {
        const statusCode = r2Err?.$metadata?.httpStatusCode || 500;
        const errCode = r2Err?.name || r2Err?.Code || "R2Error";
        console.error("[Proxy Serverless R2 Error]:", {
          method: req.method,
          bucket: R2_BUCKET_NAME,
          key,
          statusCode,
          errCode,
          message: r2Err?.message || String(r2Err),
          diagnostics: getR2EnvDiagnostics(),
        });
        const outStatus =
          statusCode === 404 || errCode === "NoSuchKey" || errCode === "NotFound"
            ? 404
            : statusCode === 403 || errCode === "AccessDenied"
            ? 403
            : 500;
        return res.status(outStatus).send(`Failed to stream from R2: ${r2Err?.message || errCode}`);
      }
    }

    // Case C: Other HTTP/HTTPS URL fallback
    if (decodedUrl.startsWith("http://") || decodedUrl.startsWith("https://")) {
      const response = await fetch(decodedUrl, {
        method: isHead ? "HEAD" : "GET",
      });
      if (!response.ok) {
        return res.status(response.status).send("Failed to fetch file from storage");
      }

      const queryFilename =
        (typeof req.query.filename === "string" && req.query.filename) ||
        path.basename(decodedUrl.split("?")[0]) ||
        "document";
      const detectedType =
        getMimeFromPath(decodedUrl) ||
        getMimeFromPath(queryFilename) ||
        response.headers.get("content-type") ||
        "application/octet-stream";

      res.setHeader("Content-Type", detectedType);
      const contentLength = response.headers.get("content-length");
      if (contentLength) res.setHeader("Content-Length", contentLength);
      res.setHeader("Content-Disposition", buildContentDisposition(isDownload, queryFilename));
      res.setHeader("Cache-Control", "public, max-age=86400");

      if (isHead) return res.status(200).end();
      const arrayBuffer = await response.arrayBuffer();
      return res.send(Buffer.from(arrayBuffer));
    }

    return res.status(400).send("Invalid URL domain");
  } catch (error) {
    console.error("[Proxy Serverless Error]:", error);
    return res.status(500).send(`Proxy internal error: ${error?.message || "Unknown error"}`);
  }
}
