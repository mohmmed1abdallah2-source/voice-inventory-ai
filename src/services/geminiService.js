const MODELS_FALLBACK_ORDER = [
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
];

const REQUEST_TIMEOUT_MS = 30000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callGeminiModel(modelName, spokenText, apiKey, systemInstruction) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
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

      const isOverloaded =
        response.status === 429 ||
        response.status === 500 ||
        response.status === 502 ||
        response.status === 503 ||
        response.status === 504 ||
        /high demand|overloaded|unavailable|quota|rate/i.test(errMsg);

      const error = new Error(errMsg);
      error.isOverloaded = isOverloaded;
      throw error;
    }

    const data = await response.json();
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      const reason = data.promptFeedback?.blockReason;
      throw new Error(
        reason
          ? `تم رفض الطلب بواسطة إعدادات الأمان: ${reason}`
          : "وصل رد فارغ من Gemini. حاول إرسال الأمر مرة أخرى."
      );
    }

    const parsed = JSON.parse(rawText);
    if (!Array.isArray(parsed)) {
      throw new Error("استجابة Gemini ليست قائمة JSON صالحة.");
    }
    return parsed;
  } catch (error) {
    if (error.name === "AbortError") {
      const timeoutError = new Error(
        "استغرق اتصال Gemini أكثر من 30 ثانية. تحقق من الإنترنت ثم أعد المحاولة."
      );
      timeoutError.isOverloaded = true;
      throw timeoutError;
    }
    if (error instanceof TypeError) {
      const networkError = new Error(
        "تعذر الاتصال بخوادم Gemini. تحقق من اتصال الإنترنت وإعدادات الشبكة."
      );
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
  if (!apiKey) {
    throw new Error("يرجى إدخال مفتاح Gemini API أولاً من الإعدادات.");
  }

  const currentPreview = currentItems
    .slice(0, 150)
    .map((i) => `${i.item_name} (${i.unit})`)
    .join(" | ");

  const catalogPreview = catalog
    .slice(0, 250)
    .map(
      (c) =>
        `${c.item_name} (${c.unit}) [شراء:${c.purchase_price || 0}, بيع:${c.sale_price || 0}, انتهاء:${c.expiry_date || ""}]`
    )
    .join(" | ");

  const systemInstruction = `
أنت مساعد ذكي متخصص في جرد البضائع الفعلي (صيدليات، بقالات، مخازن) باللغة العربية واللهجات العامية.
مهمتك تحليل النص الصوتي القادم وتحويله إلى مصفوفة JSON من العمليات.

نطاق الجرد المحدد مسبقاً:
${scopeContext || "عام (بقالة أو صيدلية أو مخزن)"}

الأصناف المجرودة حالياً في الجدول (أولوية قصوى للمطابقة):
${currentPreview || "لا توجد أصناف مجرودة بعد"}

قائمة الأصناف المرجعية المعتمدة:
${catalogPreview || "لا توجد قائمة مرجعية سابقة"}

القواعد الصارمة:
1. استخرج كل صنف مذكور في الجملة كعنصر مستقل في المصفوفة.
2. إذا كان الصنف المنطوق يشير إلى نفس الصنف الموجود في "الأصناف المجرودة حالياً في الجدول" أو في "القائمة المرجعية" (حتى لو أُضيفت أو حُذفت "ال" التعريف أو اختلف حرف بسيط)، استخدم نفس "item_name" و "unit" الموجودين بالضبط لكي يتم جمع الكمية فوقه.
3. وحدات القياس المعتمدة: ("حبة"، "كرتون"، "باكت"، "شريط"، "علبة"، "قارورة"، "كيس"، "جرام"، "مل").
4. تاريخ الانتهاء "expiry_date": بصيغة "YYYY-MM" أو "YYYY-MM-DD" أو "" إذا لم يُذكر.
5. حدد نوع العملية "action":
   - "add": لإضافة كمية مجرودة أو جمعها فوق الصنف الموجود (الافتراضي).
   - "update": لتعديل الكمية المجرودة أو الأسعار أو تاريخ الانتهاء لصنف موجود.
   - "delete": لحذف صنف محدد.
   - "delete_last": إذا قال "احذف الأخير" أو "تراجع".
6. الحقول المطلوبة لكل عنصر:
   - "action": ("add" | "update" | "delete" | "delete_last")
   - "item_name": اسم الصنف نظيفاً ومطابقاً للموجود إن سبق ذكره.
   - "unit": وحدة القياس.
   - "counted_qty": الكمية المجرودة كرقم (Number).
   - "purchase_price": سعر الشراء للوحدة كرقم (0 إذا لم يُذكر).
   - "sale_price": سعر البيع للوحدة كرقم (0 إذا لم يُذكر).
   - "expiry_date": نص تاريخ الانتهاء أو "".

أرجع النتيجة بصيغة JSON Array صالحة فقط بدون أي نص إضافي أو علامات Markdown.
`;

  let lastError = null;

  for (const modelName of MODELS_FALLBACK_ORDER) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        return await callGeminiModel(
          modelName,
          spokenText,
          apiKey,
          systemInstruction
        );
      } catch (err) {
        lastError = err;
        if (err.isOverloaded) {
          if (attempt < 2) await sleep(attempt * 1000);
          continue;
        }
        throw err;
      }
    }
  }

  throw (
    lastError ||
    new Error("تعذر إكمال الطلب حالياً. تحقق من الإنترنت ومفتاح Gemini ثم أعد المحاولة.")
  );
}
