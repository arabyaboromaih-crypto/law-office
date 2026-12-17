import { GoogleGenAI, ThinkingLevel } from "@google/genai";

const PRIMARY_MODELS = ["gemini-4-hydrogen", "gemini-3.5-flash-lite"];
const GEMINI_TIMEOUT_MS = 45000;

let cachedKey = "";
let cachedClient = null;

function getGeminiClient() {
  const apiKey = String(process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    const err = new Error("لم يتم تكوين مفتاح الربط السحابي (GEMINI_API_KEY) في متغيرات بيئة الخادم.");
    err.statusCode = 503;
    err.errorCode = "GEMINI_API_KEY_MISSING";
    throw err;
  }

  if (!cachedClient || cachedKey !== apiKey) {
    cachedKey = apiKey;
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        timeout: GEMINI_TIMEOUT_MS,
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return cachedClient;
}

/**
 * Validates that browser Origin (when sent) matches Host / X-Forwarded-Host
 * to protect the server's Gemini endpoint against unauthorized cross-origin calls.
 */
export function isAllowedOrigin(req) {
  const origin = req.headers?.origin;
  if (!origin) return true; // Same-origin server/CLI or non-CORS requests

  const stripDefaultPort = (host) =>
    String(host || "").trim().toLowerCase().replace(/:(80|443)$/, "");

  try {
    const originUrl = new URL(String(origin));
    const originHost = stripDefaultPort(originUrl.host);
    const forwardedHost = stripDefaultPort(
      String(req.headers?.["x-forwarded-host"] || "").split(",")[0]
    );
    const hostHeader = stripDefaultPort(
      String(req.headers?.host || "").split(",")[0]
    );

    if (forwardedHost && originHost === forwardedHost) return true;
    if (hostHeader && originHost === hostHeader) return true;

    const vercelHosts = [
      process.env.VERCEL_URL,
      process.env.VERCEL_BRANCH_URL,
      process.env.VERCEL_PROJECT_PRODUCTION_URL,
    ]
      .map((h) => stripDefaultPort(h))
      .filter(Boolean);
    if (vercelHosts.includes(originHost)) return true;

    const appUrl = String(process.env.APP_URL || "").trim();
    if (appUrl && appUrl !== "MY_APP_URL") {
      try {
        if (stripDefaultPort(new URL(appUrl).host) === originHost) return true;
      } catch {
        // ignore invalid APP_URL
      }
    }

    if (
      originUrl.hostname === "localhost" ||
      originUrl.hostname === "127.0.0.1"
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Strips base64 / data URLs and oversized fields from case payload while preserving
 * all legal details, sessions, documents metadata, and permission boundaries.
 */
export function sanitizeCasePayloadForAi(rawCaseData) {
  if (!rawCaseData || typeof rawCaseData !== "object") return null;

  const redactString = (val) => {
    if (typeof val !== "string") return val;
    if (val.startsWith("data:") && val.length > 160) {
      return "[مرفق محفوظ]";
    }
    if (val.length > 12000) {
      return `${val.slice(0, 12000)}... [تم اختصار النص الطويل]`;
    }
    return val;
  };

  const sanitizeValue = (val, depth = 0) => {
    if (depth > 8) return undefined;
    if (val === null || val === undefined) return val;
    if (typeof val === "string") return redactString(val);
    if (typeof val === "number" || typeof val === "boolean") return val;
    if (Array.isArray(val)) {
      return val.slice(0, 150).map((item) => sanitizeValue(item, depth + 1));
    }
    if (typeof val === "object") {
      const out = {};
      for (const [k, v] of Object.entries(val)) {
        if (
          k === "dataUrl" ||
          k === "base64" ||
          k === "fileData" ||
          k === "rawContent"
        ) {
          continue;
        }
        const cleaned = sanitizeValue(v, depth + 1);
        if (cleaned !== undefined) out[k] = cleaned;
      }
      return out;
    }
    return undefined;
  };

  return sanitizeValue(rawCaseData, 0);
}

function classifyGeminiError(err) {
  const rawMsg = String(err?.message || err || "");
  const lower = rawMsg.toLowerCase();
  const status = Number(err?.status || err?.statusCode || 0);

  if (err?.errorCode === "GEMINI_API_KEY_MISSING") {
    return {
      statusCode: 503,
      errorCode: "GEMINI_API_KEY_MISSING",
      message:
        "⚠️ لم يتم تكوين مفتاح الذكاء الاصطناعي (GEMINI_API_KEY) في إعدادات الخادم (Settings > Secrets). يرجى إضافته أولاً.",
    };
  }

  if (
    status === 400 &&
    (lower.includes("api_key_invalid") ||
      lower.includes("api key not valid") ||
      lower.includes("invalid api key"))
  ) {
    return {
      statusCode: 403,
      errorCode: "GEMINI_API_KEY_INVALID",
      message:
        "⚠️ مفتاح الربط السحابي (GEMINI_API_KEY) غير صالح. يرجى التحقق من صحة المفتاح في إعدادات الخادم (Settings > Secrets).",
    };
  }

  if (
    status === 401 ||
    status === 403 ||
    lower.includes("permission_denied") ||
    lower.includes("permission denied")
  ) {
    return {
      statusCode: 403,
      errorCode: "GEMINI_PERMISSION_DENIED",
      message:
        "⚠️ مفتاح Gemini API لا يملك صلاحية الوصول إلى الخدمة المطلوبة. يرجى مراجعة صلاحيات المفتاح في Settings > Secrets.",
    };
  }

  if (
    status === 429 ||
    lower.includes("resource_exhausted") ||
    lower.includes("quota") ||
    lower.includes("rate limit")
  ) {
    return {
      statusCode: 429,
      errorCode: "GEMINI_QUOTA_EXCEEDED",
      message:
        "⚠️ تم استنفاد حد الاستخدام أو الحصة المتاحة لمفتاح Gemini API حالياً. يرجى المحاولة بعد قليل أو مراجعة حصة الحساب.",
    };
  }

  if (
    lower.includes("timeout") ||
    lower.includes("aborted") ||
    lower.includes("etimedout") ||
    status === 504
  ) {
    return {
      statusCode: 504,
      errorCode: "GEMINI_TIMEOUT",
      message:
        "⚠️ انتهت مهلة الاتصال بخدمة Gemini بسبب بطء الاستجابة السحابية. يرجى إعادة المحاولة.",
    };
  }

  if (
    status === 503 ||
    lower.includes("unavailable") ||
    lower.includes("high demand")
  ) {
    return {
      statusCode: 503,
      errorCode: "GEMINI_UNAVAILABLE",
      message:
        "⚠️ خدمة Gemini تشهد ضغطاً مؤقتاً حالياً. يرجى المحاولة مرة أخرى خلال لحظات.",
    };
  }

  if (status === 404 || lower.includes("not_found")) {
    return {
      statusCode: 502,
      errorCode: "GEMINI_MODEL_NOT_FOUND",
      message:
        "⚠️ تعذر الوصول إلى نموذج التحليل المحدد على خادم Gemini. يرجى التحقق من إعدادات النموذج والمفتاح.",
    };
  }

  return {
    statusCode: 502,
    errorCode: "GEMINI_UPSTREAM_ERROR",
    message:
      "⚠️ تعذر إتمام الاتصال بخدمة Gemini API حالياً. يرجى مراجعة الاتصال بالإنترنت وإعدادات مفتاح الربط السحابي.",
  };
}

function isFatalAuthOrConfigError(classified) {
  return (
    classified.errorCode === "GEMINI_API_KEY_MISSING" ||
    classified.errorCode === "GEMINI_API_KEY_INVALID" ||
    classified.errorCode === "GEMINI_PERMISSION_DENIED"
  );
}

function buildPrompts(action, safeCaseData, query = "") {
  const serializedCase = JSON.stringify(safeCaseData, null, 2);
  const systemInstruction =
    "أنت المساعد القانوني الذكي لمؤسسة رميح للمحاماة والاستشارات القانونية في مصر. " +
    "تعتمد إجاباتك وتحليلاتك حصراً على بيانات القضية والجلسات والمستندات والصلاحيات المرفقة في الطلب وفق قواعد القانون المصري وإجراءات التقاضي أمام المحاكم المصرية. " +
    "لا تختلق أي بيانات أو جلسات أو مبالغ أو مستندات غير واردة في بيانات القضية المرفقة. " +
    "إذا كان قسم محدد (مثل البيانات المالية أو الخبراء أو التحقيقات) محجوباً حسب صلاحيات المستخدم أو غير متوفر، وضّح ذلك بأسلوب مهني موجز. " +
    "رتب الإجابة بعناوين ونقاط واضحة بصيغة Markdown عربية احترافية.";

  if (action === "summarize") {
    return {
      systemInstruction,
      prompt: `يرجى قراءة وتحليل بيانات القضية الحالية الممثلة بتنسيق JSON:\n${serializedCase}\n\nالمطلوب: تقديم "ملخص قانوني تنفيذي وشامل" للقضية باللغة العربية يشمل:\n1. الموقف الحالي للقضية وأطرافها (الموكل والخصوم والصفات).\n2. المحكمة المختصة والدائرة وسجل الجلسات والقرارات السابقة وموعد الجلسة القادمة إن وُجد.\n3. المستندات والمرفقات والطلبات والإعلانات والتذاكر المرتبطة بالقضية.\n4. الموقف المالي (فقط إذا كانت البيانات المالية متاحة ضمن صلاحيات المستخدم الحالية).\n5. توصية إجرائية عملية ومحددة للمحامي قبل الجلسة القادمة.`,
    };
  }

  if (action === "strategy") {
    return {
      systemInstruction,
      prompt: `اقرأ بيانات القضية الحالية بعناية:\n${serializedCase}\n\nالمطلوب: بناء "خطة دفاع واستراتيجية قانونية ذكية" لهذه القضية باللغة العربية تشمل:\n1. نقاط القوة القانونية والمستندات الداعمة لموقف الموكل.\n2. الثغرات أو الدفوع المحتملة من الخصم وكيفية الرد عليها وتفاديها.\n3. الدفوع الشكلية والموضوعية المناسبة لنوع الدعوى ودرجة التقاضي.\n4. قائمة الإجراءات والمستندات الإضافية المطلوب تجهيزها لتدعيم ملف القضية.`,
    };
  }

  return {
    systemInstruction,
    prompt: `إليك بيانات القضية الحالية للرجوع إليها:\n${serializedCase}\n\nاستفسار المحامي بخصوص هذه القضية:\n"${String(query || "").trim()}"\n\nالمطلوب: الإجابة بدقة ومهنية قانونية استناداً إلى تفاصيل هذه القضية، وجلساتها، ومستنداتها، وصلاحيات المستخدم المتاحة في البيانات المرفقة.`,
  };
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function analyzeCaseWithGemini({ action, caseData, query = "" }) {
  if (!["summarize", "strategy", "chat"].includes(action)) {
    const err = new Error("الإجراء المطلوب غير مدعوم.");
    err.statusCode = 400;
    err.errorCode = "INVALID_ACTION";
    throw err;
  }

  if (!caseData || typeof caseData !== "object") {
    const err = new Error("بيانات القضية مطلوبة لإجراء التحليل.");
    err.statusCode = 400;
    err.errorCode = "CASE_DATA_REQUIRED";
    throw err;
  }

  if (action === "chat" && !String(query || "").trim()) {
    const err = new Error("يرجى كتابة السؤال أو الطلب قبل الإرسال.");
    err.statusCode = 400;
    err.errorCode = "QUERY_REQUIRED";
    throw err;
  }

  const ai = getGeminiClient();
  const safeCaseData = sanitizeCasePayloadForAi(caseData);
  const { systemInstruction, prompt } = buildPrompts(action, safeCaseData, query);

  let lastErr = null;
  let lastClassified = null;

  for (let idx = 0; idx < PRIMARY_MODELS.length; idx++) {
    const modelName = PRIMARY_MODELS[idx];
    const maxAttempts = idx === PRIMARY_MODELS.length - 1 ? 2 : 1;
    const perCallTimeoutMs = idx === 0 ? 18000 : 30000;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const callController = new AbortController();
      const timeoutHandle = setTimeout(() => {
        callController.abort(new Error("GEMINI_TIMEOUT"));
      }, perCallTimeoutMs);

      try {
        console.log(
          `[Gemini API]: Calling model=${modelName} (attempt ${attempt}/${maxAttempts}) action=${action}`
        );
        const response = await ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            abortSignal: callController.signal,
          },
        });

        const text = typeof response?.text === "string" ? response.text.trim() : "";
        if (!text) {
          throw new Error("EMPTY_GEMINI_RESPONSE");
        }

        console.log(`[Gemini API]: Success using model=${modelName}`);
        return {
          response: text,
          model: modelName,
        };
      } catch (err) {
        lastErr = err;
        lastClassified = classifyGeminiError(err);
        console.warn(
          `[Gemini API Failure]: model=${modelName} attempt=${attempt} code=${lastClassified.errorCode} status=${err?.status || err?.statusCode || "n/a"} msg=${String(err?.message || err).slice(0, 300)}`
        );

        if (isFatalAuthOrConfigError(lastClassified)) {
          const authErr = new Error(lastClassified.message);
          authErr.statusCode = lastClassified.statusCode;
          authErr.errorCode = lastClassified.errorCode;
          throw authErr;
        }

        if (attempt < maxAttempts) {
          await delay(800 * attempt);
        }
      } finally {
        clearTimeout(timeoutHandle);
      }
    }
  }

  const finalError = lastClassified || classifyGeminiError(lastErr);
  const outErr = new Error(finalError.message);
  outErr.statusCode = finalError.statusCode;
  outErr.errorCode = finalError.errorCode;
  throw outErr;
}
