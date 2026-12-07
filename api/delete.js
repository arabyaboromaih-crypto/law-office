import { deleteR2Object } from "./_r2.js";

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "*");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST" && req.method !== "DELETE") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  try {
    let key = typeof req.query?.key === "string" ? req.query.key : "";
    let url = typeof req.query?.url === "string" ? req.query.url : "";

    if (req.body && typeof req.body === "object") {
      key = req.body.key || key;
      url = req.body.url || url;
    }

    const result = await deleteR2Object({ key, url });
    return res.status(result.deleted || result.skipped ? 200 : result.statusCode || 500).json(result);
  } catch (error) {
    console.error("[R2 Delete Endpoint Error]:", error);
    return res.status(500).json({
      deleted: false,
      errorCode: "DELETE_HANDLER_ERROR",
      reason: error?.message || "Unexpected deletion failure",
    });
  }
}
