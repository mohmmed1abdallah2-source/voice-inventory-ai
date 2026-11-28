const MODELS_FALLBACK_ORDER = [
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
];

const REQUEST_TIMEOUT_MS = 30000;
const ALLOWED_ACTIONS = new Set(["add", "update", "delete", "delete_last"]);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cleanOptionalText(value) {
  const text = String(value ?? "").trim();
  if (!text || /^(غير محدد|غير معروف|غير متوفر|لا يوجد|ما اعرف|لا اعرف)$/i.test(text)) return "";
  return text;
}

function normalizeParsedActions(actions) {
  if (!Array.isArray(actions)) {
    throw new Error("لم أتمكن من فهم بيانات الأصناف. أعد صياغة الكلام بوضوح.");
  }
  return actions
    .filter((action) => action && ALLOWED_ACTIONS.has(action.action))
    .map((action) => {
      const numeric = (value) => {
        if (value === null || value === undefined || value === "") return null;
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : null;
      };
      return {
        action: action.action,
        item_name: cleanOptionalText(action.item_name),
        unit: cleanOptionalText(action.unit),
        counted_qty: numeric(action.counted_qty ?? action.quantity),
        purchase_price: numeric(action.purchase_price),
        sale_price: numeric(action.sale_price),
        expiry_date: cleanOptionalText(action.expiry_date),
        location: cleanOptionalText(action.location),
        condition_notes: cleanOptionalText(action.condition_notes),
      };
    });
}

async function callGeminiModel(modelName, spokenText, apiKey, systemInstruction) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`;
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [{ parts: [{ text: spokenText }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.1,
          thinkingConfig: { thinkingLevel: "low" },
        },
      }),
    });

    if (!response.ok) {
      let errMsg = `فشل الاتصال بالنموذج (${response.status})`;
      try {
        const err = await response.json();
        errMsg = err.error?.message || errMsg;
      } catch (_) {}
      const isOverloaded = [429, 500, 502, 503, 504].includes(response.status) ||
        /high demand|overloaded|unavailable|quota|rate/i.test(errMsg);
      const error = new Error(errMsg);
      error.isOverloaded = isOverloaded;
      throw error;
    }

    const data = await response.json();
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      const reason = data.promptFeedback?.blockReason;
      throw new Error(reason
        ? `تم رفض الطلب بواسطة إعدادات الأمان: ${reason}`
        : "وصل رد فارغ من Gemini. حاول إرسال الأمر مرة أخرى.");
    }
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (_) {
      throw new Error("تعذر قراءة نتيجة تحليل الصوت. أعد المحاولة أو استخدم الإدخال النصي.");
    }
    return normalizeParsedActions(parsed);
  } catch (error) {
    if (error.name === "AbortError") {
      const timeoutError = new Error("استغرق اتصال Gemini أكثر من 30 ثانية. تحقق من الإنترنت ثم أعد المحاولة.");
      timeoutError.isOverloaded = true;
      throw timeoutError;
    }
    if (error instanceof TypeError) {
      const networkError = new Error("تعذر الاتصال بخوادم Gemini. تحقق من اتصال الإنترنت وإعدادات الشبكة.");
      networkError.isOverloaded = true;
      throw networkError;
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function parseVoiceCommand(
  spokenText,
  apiKey,
  catalog = [],
  scopeContext = "",
  currentItems = []
) {
  if (!apiKey) throw new Error("يرجى إدخال مفتاح Gemini API أولاً من الإعدادات.");
  if (!String(spokenText || "").trim()) throw new Error("لم يتم التقاط كلام. حاول التحدث بوضوح.");

  const currentPreview = currentItems.slice(0, 150)
    .map((item) => `${item.item_name} (الوحدة: ${item.unit}, الصلاحية: ${item.expiry_date || "غير محددة"})`)
    .join(" | ");
  const catalogPreview = catalog.slice(0, 250)
    .map((item) => `${item.item_name} (الوحدة: ${item.unit}) [شراء:${item.purchase_price || 0}, بيع:${item.sale_price || 0}, انتهاء:${item.expiry_date || ""}]`)
    .join(" | ");

  const systemInstruction = `
أنت مساعد متخصص في تحويل الكلام العربي واللهجات اليمنية إلى بيانات جرد دقيقة للصيدليات والبقالات والمخازن.
أعد JSON Array فقط، وكل عنصر عملية مستقلة. لا تخمّن أي معلومة غير منطوقة.

نطاق الجرد: ${scopeContext || "عام"}
الأصناف الحالية: ${currentPreview || "لا توجد"}
القائمة المرجعية: ${catalogPreview || "لا توجد"}

ترتيب حقول الصنف:
1) item_name: الاسم التجاري/العلمي مع التركيز والشكل الدوائي داخل الاسم عند ذكرهما.
2) unit: وحدة العد، ويجب أن تكون من: حبة، كرتون، باكت، شريط، علبة، قارورة، كيس، جرام، مل. إذا لم تُذكر ولم توجد مطابقة واضحة في القائمة المرجعية فأعد "" ولا تخترع وحدة.
3) counted_qty: الكمية الفعلية كرقم. لا تستنتجها من السعر أو من اسم العبوة.
4) purchase_price: تكلفة الوحدة كرقم، أو null إن لم تُذكر.
5) sale_price: سعر البيع للوحدة كرقم، أو null إن لم يُذكر.
6) expiry_date: YYYY-MM أو YYYY-MM-DD، أو "" إذا لم يذكر. لا تخترع تاريخاً.
7) location: موقع التخزين مثل الرف أو الثلاجة، أو "" إن لم يذكر.
8) condition_notes: الحالة/الملاحظات مثل سليم أو تالف أو قريب الانتهاء أو منتهي الصلاحية، أو "" إن لم تذكر.

قواعد صارمة:
- افصل كل صنف مذكور في الكلام إلى عنصر مستقل.
- طابق الاسم مع القائمة الحالية والمرجعية فقط عند وجود تطابق واضح. لا تغيّر الاسم المرجعي المعروف.
- إذا ذكر المستخدم أكثر من تاريخ صلاحية للصنف نفسه، أنشئ عملية مستقلة لكل دفعة بتاريخها وكميتها؛ لا تجمع الدفعات ذات تواريخ الصلاحية المختلفة.
- إذا لم يذكر تاريخ الصلاحية، أعده فارغاً ولا تدمج الصنف تلقائياً مع دفعة ذات تاريخ صلاحية معروف.
- لا تعتبر "غير محدد" أو "غير معروف" أو "غير متوفر" قيماً فعلية؛ أعد الحقل الاختياري فارغاً أو null.
- الأرقام المنطوقة تُحوّل إلى أرقام صحيحة. لا تضف أصفاراً أو عملة من عندك.
- action: add للإضافة والجمع على دفعة مطابقة تماماً؛ update لتعديل صنف موجود؛ delete لحذف صنف محدد؛ delete_last للتراجع عن آخر صنف.
- لا تنفذ الحفظ أو الموافقة. أنت تستخرج البيانات فقط.
- لا تُخرج أي عملية إضافة إذا لم تستطع تحديد اسم الصنف؛ لا تُخرج تخمينات.

كل عنصر يجب أن يحتوي على:
{
 "action":"add|update|delete|delete_last",
 "item_name":"",
 "unit":"",
 "counted_qty":null,
 "purchase_price":null,
 "sale_price":null,
 "expiry_date":"",
 "location":"",
 "condition_notes":""
}
أعد JSON Array صالحاً فقط دون Markdown أو شرح.
`;

  let lastError = null;
  for (const modelName of MODELS_FALLBACK_ORDER) {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        return await callGeminiModel(modelName, spokenText, apiKey, systemInstruction);
      } catch (error) {
        lastError = error;
        if (error.isOverloaded) {
          if (attempt < 2) await sleep(attempt * 1000);
          continue;
        }
        throw error;
      }
    }
  }
  throw lastError || new Error("تعذر إكمال الطلب حالياً. تحقق من الإنترنت ومفتاح Gemini ثم أعد المحاولة.");
}
