import { handleVerifyPasswordRequest } from "../_authVerify.js";

export default async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({
      verified: false,
      error: "طريقة الطلب غير مدعومة.",
      code: "METHOD_NOT_ALLOWED",
    });
  }

  return handleVerifyPasswordRequest(req, res);
}
