import { analyzeCaseWithGemini, isAllowedOrigin } from "../_gemini.js";

export const config = {
  api: {
    bodyParser: {
      sizeLimit: "10mb",
    },
  },
};

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");

  if (req.method !== "POST") {
    return res.status(405).json({
      error: "طريقة الطلب غير مدعومة، يرجى استخدام POST.",
      code: "METHOD_NOT_ALLOWED",
    });
  }

  if (!isAllowedOrigin(req)) {
    return res.status(403).json({
      error: "طلب غير مصرح به من هذا النطاق.",
      code: "FORBIDDEN_ORIGIN",
    });
  }

  try {
    let body = req.body;
    if (typeof body === "string") {
      try {
        body = JSON.parse(body);
      } catch {
        return res.status(400).json({
          error: "صيغة بيانات الطلب غير صالحة.",
          code: "INVALID_JSON_BODY",
        });
      }
    }

    const { action, caseData, query } = body || {};
    const result = await analyzeCaseWithGemini({ action, caseData, query });
    return res.status(200).json(result);
  } catch (err) {
    const statusCode = Number(err?.statusCode) || 500;
    const code = err?.errorCode || "GEMINI_SERVER_ERROR";
    return res.status(statusCode).json({
      error: err?.message || "حدث خطأ أثناء الاتصال بخدمة Gemini للتحليل القانوني.",
      code,
    });
  }
}
