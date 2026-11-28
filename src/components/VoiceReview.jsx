import React from "react";
import { CheckCircle2, AlertTriangle, X, Pencil } from "lucide-react";

const UNITS = ["حبة", "كرتون", "باكت", "شريط", "علبة", "قارورة", "كيس", "جرام", "مل"];
const FIELDS = [
  ["item_name", "اسم الصنف"],
  ["unit", "وحدة القياس"],
  ["counted_qty", "الكمية الفعلية"],
  ["purchase_price", "تكلفة الوحدة"],
  ["sale_price", "سعر البيع"],
  ["expiry_date", "تاريخ الصلاحية"],
  ["location", "الموقع"],
  ["condition_notes", "الحالة والملاحظات"],
];

function validateAction(action) {
  if (action.action === "delete_last") return null;
  if (!String(action.item_name || "").trim()) return "اسم الصنف مطلوب";
  if (!String(action.unit || "").trim()) return "وحدة القياس مطلوبة";
  const hasQty = action.counted_qty !== null && action.counted_qty !== undefined && action.counted_qty !== "";
  const qty = Number(action.counted_qty);
  if (hasQty && (!Number.isFinite(qty) || qty < 0)) return "الكمية يجب أن تكون رقماً غير سالب";
  if (action.action === "add" && (!hasQty || qty <= 0)) return "كمية الإضافة يجب أن تكون أكبر من صفر";
  if (action.action === "update" && !hasQty &&
      !action.purchase_price && !action.sale_price && !action.expiry_date &&
      !action.location && !action.condition_notes) return "أدخل الحقل الذي تريد تعديله على الأقل";
  for (const field of ["purchase_price", "sale_price"]) {
    const value = Number(action[field] || 0);
    if (!Number.isFinite(value) || value < 0) return "الأسعار يجب أن تكون أرقاماً غير سالبة";
  }
  const expiry = String(action.expiry_date || "").trim();
  if (expiry && !/^\d{4}-\d{2}(-\d{2})?$/.test(expiry)) return "تاريخ الصلاحية يجب أن يكون YYYY-MM أو YYYY-MM-DD";
  if (expiry) {
    const [year, month, day] = expiry.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day || 1));
    if (year < 1900 || month < 1 || month > 12 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || (day && date.getUTCDate() !== day)) {
      return "تاريخ الصلاحية غير صحيح";
    }
  }
  return null;
}

function normalizeName(value) {
  return String(value || "").toLowerCase().replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[\u064B-\u065F\u0670]/g, "").replace(/(^|\s)ال(?=\S)/g, "$1").replace(/\s+/g, " ").trim();
}

function editDistance(left, right) {
  const a = normalizeName(left);
  const b = normalizeName(right);
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const saved = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = saved;
    }
  }
  return row[b.length];
}

function getNameSuggestions(name, knownItems) {
  const normalized = normalizeName(name);
  if (!normalized || normalized.length < 3) return [];
  const unique = new Map();
  knownItems.forEach((item) => {
    const candidateName = String(item.item_name || "").trim();
    const candidateNorm = normalizeName(candidateName);
    if (!candidateName || candidateNorm === normalized || unique.has(candidateNorm)) return;
    const similarity = 1 - editDistance(normalized, candidateNorm) / Math.max(normalized.length, candidateNorm.length, 1);
    if (similarity >= 0.48) unique.set(candidateNorm, { ...item, similarity });
  });
  return [...unique.values()].sort((a, b) => b.similarity - a.similarity).slice(0, 3);
}

export default function VoiceReview({ actions, onChange, onConfirm, onCancel, knownItems = [], currentItems = [] }) {
  const errors = actions.map((action) => {
    const basicError = validateAction(action);
    if (basicError) return basicError;
    if (["update", "delete"].includes(action.action)) {
      const name = normalizeName(action.item_name);
      const unit = normalizeName(action.unit);
      const expiry = normalizeName(action.expiry_date);
      const matches = currentItems.filter((item) =>
        normalizeName(item.item_name) === name &&
        (!unit || normalizeName(item.unit) === unit) &&
        (!expiry || normalizeName(item.expiry_date) === expiry)
      );
      if (!matches.length) return "الصنف غير موجود في الجرد الحالي؛ ألغِ المسودة وأعد إدخاله كصنف جديد أو صحح الاسم";
      if (!expiry && matches.length > 1) return "يوجد أكثر من دفعة لهذا الصنف؛ حدّد تاريخ الصلاحية حتى لا تعدّل أو تحذف الدفعة الخطأ";
    }
    return null;
  });
  const invalidCount = errors.filter(Boolean).length;
  const actionLabel = (action) => ({
    add: "إضافة",
    update: "تعديل",
    delete: "حذف",
    delete_last: "تراجع عن آخر صنف",
  }[action] || "عملية");

  const update = (index, changes) => {
    onChange(actions.map((action, i) => i === index ? { ...action, ...changes } : action));
  };

  return (
    <section className="max-w-4xl mx-auto px-4 pt-4 pb-3" dir="rtl">
      <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 shadow-sm">
        <div className="flex items-start gap-3 mb-3">
          <AlertTriangle className="w-6 h-6 text-amber-700 shrink-0 mt-0.5" />
          <div className="flex-1">
            <h2 className="font-extrabold text-amber-950">راجع البيانات قبل اعتماد الجرد</h2>
            <p className="text-sm text-amber-900 mt-1">لم تُحفظ هذه العمليات بعد. صحّح أي اسم أو رقم أو تاريخ غير مؤكد، ثم اعتمدها.</p>
          </div>
          <button type="button" onClick={onCancel} className="p-1 rounded-lg hover:bg-amber-100" aria-label="إلغاء المراجعة"><X className="w-5 h-5" /></button>
        </div>

        <div className="space-y-3">
          {actions.map((action, index) => {
            const suggestions = getNameSuggestions(action.item_name, knownItems);
            const sameBatchExists = action.action === "add" && currentItems.some((item) =>
              normalizeName(item.item_name) === normalizeName(action.item_name) &&
              normalizeName(item.unit) === normalizeName(action.unit) &&
              normalizeName(item.expiry_date || "") === normalizeName(action.expiry_date || "")
            );
            return (
            <div key={action.review_id || index} className="bg-white border border-amber-200 rounded-xl p-3">
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="text-sm font-bold text-slate-800">الصنف {index + 1}</span>
                <span className="text-xs font-bold rounded-full px-2.5 py-1 bg-slate-100 text-slate-700">{actionLabel(action.action)}</span>
              </div>
              {action.action === "delete_last" ? (
                <p className="text-sm text-rose-700">سيتم حذف آخر صنف مسجل عند الاعتماد.</p>
              ) : action.action === "delete" ? (
                <div className="space-y-2">
                  <p className="font-bold text-rose-700">سيتم حذف هذا الصنف بعد التأكيد:</p>
                  <label className="text-xs text-slate-600 flex flex-col gap-1">
                    اسم الصنف
                    <input value={action.item_name || ""} onChange={(e) => update(index, { item_name: e.target.value })} className="border rounded-lg px-2.5 py-2 text-sm bg-white" />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-xs text-slate-600 flex flex-col gap-1">
                      الوحدة
                      <select value={action.unit || ""} onChange={(e) => update(index, { unit: e.target.value })} className="border rounded-lg px-2.5 py-2 text-sm bg-white">
                        <option value="">اختر الوحدة</option>
                        {UNITS.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
                      </select>
                    </label>
                    <label className="text-xs text-slate-600 flex flex-col gap-1">
                      تاريخ الصلاحية (عند تعدد الدفعات)
                      <input value={action.expiry_date || ""} onChange={(e) => update(index, { expiry_date: e.target.value })} placeholder="YYYY-MM أو YYYY-MM-DD" className="border rounded-lg px-2.5 py-2 text-sm bg-white" />
                    </label>
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {FIELDS.map(([field, label]) => (
                      <label key={field} className="text-xs text-slate-600 flex flex-col gap-1">
                        <span className="font-semibold">{label}</span>
                        {field === "unit" ? (
                          <select value={action.unit || ""} onChange={(e) => update(index, { unit: e.target.value })} className="border rounded-lg px-2.5 py-2 text-sm bg-white">
                            <option value="">اختر الوحدة</option>
                            {[...new Set([...(action.unit && !UNITS.includes(action.unit) ? [action.unit] : []), ...UNITS])].map(unit => <option key={unit} value={unit}>{unit}</option>)}
                          </select>
                        ) : (
                          <input
                            type={["counted_qty", "purchase_price", "sale_price"].includes(field) ? "number" : "text"}
                            min={["counted_qty", "purchase_price", "sale_price"].includes(field) ? "0" : undefined}
                            step={["counted_qty", "purchase_price", "sale_price"].includes(field) ? "any" : undefined}
                            value={action[field] ?? ""}
                            placeholder={field === "expiry_date" ? "YYYY-MM أو YYYY-MM-DD" : ""}
                            onChange={(e) => update(index, { [field]: e.target.value })}
                            className="border rounded-lg px-2.5 py-2 text-sm bg-white min-w-0"
                          />
                        )}
                        {field === "item_name" && suggestions.length > 0 && (
                          <span className="flex flex-wrap gap-1 mt-1">
                            <span className="w-full text-[10px] text-amber-700">هل تقصد أحد هذه الأصناف؟</span>
                            {suggestions.map((suggestion) => (
                              <button key={suggestion.id || suggestion.item_name} type="button" onClick={() => update(index, { item_name: suggestion.item_name, unit: suggestion.unit || action.unit })} className="text-[11px] rounded-full border border-blue-200 bg-blue-50 text-blue-800 px-2 py-1">
                                {suggestion.item_name}{suggestion.unit ? ` · ${suggestion.unit}` : ""}
                              </button>
                            ))}
                          </span>
                        )}
                      </label>
                    ))}
                  </div>
                </>
              )}
              {sameBatchExists && <p className="mt-2 text-xs text-blue-700">يوجد صنف مطابق بنفس الوحدة وتاريخ الصلاحية؛ ستُضاف الكمية إلى رصيده الحالي.</p>}
              {errors[index] && <p className="mt-2 text-xs font-bold text-rose-700">{errors[index]}</p>}
            </div>
          );
          })}
        </div>

        <div className="flex flex-col sm:flex-row gap-2 justify-between items-stretch sm:items-center mt-4">
          <p className="text-xs text-slate-600">{invalidCount ? `توجد ${invalidCount} عملية تحتاج إلى تصحيح.` : "البيانات مكتملة مبدئياً. راجعها قبل الحفظ."}</p>
          <div className="flex gap-2">
            <button type="button" onClick={onCancel} className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-bold text-sm">إلغاء</button>
            <button type="button" disabled={invalidCount > 0 || actions.length === 0} onClick={onConfirm} className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white font-bold text-sm flex items-center justify-center gap-2">
              <CheckCircle2 className="w-4 h-4" /> اعتماد وحفظ
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
