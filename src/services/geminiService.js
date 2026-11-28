const GEMINI_API_URL =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent";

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
2. **منع التكرار (مهم جداً):** إذا كان الصنف المنطوق يشير إلى نفس الصنف الموجود في "الأصناف المجرودة حالياً في الجدول" أو في "القائمة المرجعية" (حتى لو أُضيفت أو حُذفت "ال" التعريف أو اختلف حرف بسيط)، **يجب** أن تستخدم نفس "item_name" و "unit" الموجودين بالضبط لكي يتم جمع الكمية فوقه.
3. وحدات القياس المعتمدة: ("حبة"، "كرتون"، "باكت"، "شريط"، "علبة"، "قارورة"، "كيس"، "جرام"، "مل").
4. تاريخ الانتهاء "expiry_date": بصيغة "YYYY-MM" أو "YYYY-MM-DD" أو "" إذا لم يُذكر.
5. حدد نوع العملية "action":
   - "add": لإضافة كمية مجرودة أو جمعها فوق الصنف الموجود (الافتراضي).
   - "update": لتعديل الكمية المجرودة أو الأسعار أو تاريخ الانتهاء لصنف موجود (مثل: "عدل كمية الحليب إلى 10").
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

  const response = await fetch(`${GEMINI_API_URL}?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents: [{ parts: [{ text: spokenText }] }],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.1,
      },
    }),
  });

  if (!response.ok) {
    let message = "فشل الاتصال بخدمة الذكاء الاصطناعي";
    try {
      const err = await response.json();
      message = err.error?.message || message;
    } catch {
      // Keep the fallback message when the server does not return JSON.
    }
    throw new Error(message);
  }

  const data = await response.json();
  const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || "[]";
  const parsed = JSON.parse(rawText);
  if (!Array.isArray(parsed)) {
    throw new Error("استجابة الذكاء الاصطناعي ليست قائمة عمليات صالحة.");
  }
  return parsed;
}
