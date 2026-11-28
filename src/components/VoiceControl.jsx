import React, { useState, useEffect, useRef } from "react";
import { Mic, Square, Loader2, Send, Trash, ChevronRight, ListChecks } from "lucide-react";

const GUIDED_FIELDS = [
  { key: "item_name", label: "اسم الصنف", prompt: "اذكر اسم الصنف الدوائي أو التجاري" },
  { key: "form", label: "الشكل والتركيز", prompt: "اذكر الشكل الدوائي والتركيز، أو قل غير محدد" },
  { key: "unit", label: "وحدة القياس", prompt: "اذكر وحدة القياس: حبة أو علبة أو شريط أو كرتون وغيرها" },
  { key: "counted_qty", label: "الكمية الفعلية", prompt: "اذكر الكمية الفعلية بالأرقام" },
  { key: "purchase_price", label: "تكلفة الوحدة", prompt: "اذكر تكلفة الوحدة، أو قل غير متوفر" },
  { key: "sale_price", label: "سعر البيع", prompt: "اذكر سعر البيع للوحدة، أو قل غير متوفر" },
  { key: "expiry_date", label: "تاريخ الصلاحية", prompt: "اذكر تاريخ الصلاحية باليوم والشهر والسنة إن أمكن، أو قل غير معروف" },
  { key: "location", label: "الموقع", prompt: "اذكر موقع الصنف مثل الرف أو الثلاجة، أو قل غير محدد" },
  { key: "condition_notes", label: "الحالة والملاحظات", prompt: "اذكر حالة الصنف: سليم أو تالف أو قريب الانتهاء، وأي ملاحظة" },
];

export default function VoiceControl({ onCommandSubmit, isProcessing }) {
  const [isListening, setIsListening] = useState(false);
  const [accumulatedText, setAccumulatedText] = useState("");
  const [interimText, setInterimText] = useState("");
  const [manualText, setManualText] = useState("");
  const [mode, setMode] = useState("quick");
  const [guidedIndex, setGuidedIndex] = useState(0);
  const [guidedValues, setGuidedValues] = useState({});
  const recognitionRef = useRef(null);
  const isRecordingRef = useRef(false);
  const fullBufferRef = useRef("");
  const onSubmitRef = useRef(onCommandSubmit);
  const guidedModeRef = useRef(false);
  const guidedIndexRef = useRef(0);
  const guidedValuesRef = useRef({});

  useEffect(() => { onSubmitRef.current = onCommandSubmit; }, [onCommandSubmit]);

  const resetGuided = () => {
    guidedModeRef.current = false;
    guidedIndexRef.current = 0;
    guidedValuesRef.current = {};
    setGuidedIndex(0);
    setGuidedValues({});
  };

  const submitGuided = (values) => {
    const sentence = GUIDED_FIELDS.map((field) => `${field.label}: ${values[field.key] || "غير محدد"}`).join("، ");
    onSubmitRef.current(sentence);
    resetGuided();
  };

  useEffect(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return undefined;
    const recognition = new SpeechRecognition();
    recognition.lang = "ar-SA";
    recognition.interimResults = true;
    recognition.continuous = false;

    recognition.onresult = (event) => {
      let currentInterim = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const piece = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          fullBufferRef.current = `${fullBufferRef.current} ${piece}`.trim();
          setAccumulatedText(fullBufferRef.current);
          setInterimText("");
        } else {
          currentInterim += piece;
        }
      }
      if (currentInterim) setInterimText(currentInterim);
    };

    recognition.onend = () => {
      if (isRecordingRef.current) {
        window.setTimeout(() => {
          if (isRecordingRef.current) {
            try { recognition.start(); } catch (_) {}
          }
        }, 180);
        return;
      }
      setIsListening(false);
      setInterimText("");
      const captured = fullBufferRef.current.trim();
      fullBufferRef.current = "";
      setAccumulatedText("");
      if (!captured) {
        if (guidedModeRef.current) alert("لم ألتقط كلاماً واضحاً. أعد تسجيل هذا الحقل.");
        return;
      }
      if (guidedModeRef.current) {
        const field = GUIDED_FIELDS[guidedIndexRef.current];
        const nextValues = { ...guidedValuesRef.current, [field.key]: captured };
        guidedValuesRef.current = nextValues;
        setGuidedValues(nextValues);
        if (guidedIndexRef.current < GUIDED_FIELDS.length - 1) {
          guidedIndexRef.current += 1;
          setGuidedIndex(guidedIndexRef.current);
        } else {
          submitGuided(nextValues);
        }
      } else {
        onSubmitRef.current(captured);
      }
    };

    recognition.onerror = (event) => {
      if (event.error === "no-speech" || event.error === "aborted") return;
      isRecordingRef.current = false;
      setIsListening(false);
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        alert("يرجى السماح للمتصفح باستخدام الميكروفون من إعدادات الموقع.");
      } else {
        alert("تعذر استمرار التعرف الصوتي. تحقق من الإنترنت والميكروفون ثم حاول مجدداً.");
      }
    };

    recognitionRef.current = recognition;
    return () => {
      isRecordingRef.current = false;
      try { recognition.abort(); } catch (_) {}
    };
  }, []);

  const startGuided = () => {
    guidedModeRef.current = true;
    guidedIndexRef.current = 0;
    guidedValuesRef.current = {};
    setGuidedIndex(0);
    setGuidedValues({});
    setMode("guided");
  };

  const handleToggleMic = (event) => {
    event?.preventDefault();
    const recognition = recognitionRef.current;
    if (!recognition) {
      alert("متصفحك لا يدعم التعرف الصوتي. استخدم Google Chrome أو الإدخال النصي.");
      return;
    }
    if (isRecordingRef.current) {
      isRecordingRef.current = false;
      setIsListening(false);
      try { recognition.stop(); } catch (_) {}
      return;
    }
    fullBufferRef.current = "";
    setAccumulatedText("");
    setInterimText("");
    isRecordingRef.current = true;
    setIsListening(true);
    try { recognition.start(); } catch (_) {
      isRecordingRef.current = false;
      setIsListening(false);
      alert("تعذر بدء التسجيل. تحقق من صلاحية الميكروفون وحاول مرة أخرى.");
    }
  };

  const cancelRecording = () => {
    isRecordingRef.current = false;
    fullBufferRef.current = "";
    setAccumulatedText("");
    setInterimText("");
    setIsListening(false);
    resetGuided();
    try { recognitionRef.current?.abort(); } catch (_) {}
  };

  const handleManualSubmit = (event) => {
    event.preventDefault();
    if (!manualText.trim() || isProcessing) return;
    onSubmitRef.current(manualText.trim());
    setManualText("");
    resetGuided();
    setMode("quick");
  };

  const currentField = GUIDED_FIELDS[guidedIndex];
  const liveDisplay = `${accumulatedText} ${interimText}`.trim();

  return (
    <div className="fixed bottom-0 inset-x-0 bg-white border-t border-slate-200 shadow-lg p-3 z-20 select-none" dir="rtl">
      <div className="max-w-4xl mx-auto">
        <div className="flex gap-2 mb-2">
          <button type="button" disabled={isListening || isProcessing} onClick={() => { resetGuided(); setMode("quick"); }} className={`flex-1 rounded-lg py-2 text-xs font-bold ${mode === "quick" ? "bg-blue-100 text-blue-800" : "bg-slate-100 text-slate-600"}`}>إدخال سريع</button>
          <button type="button" disabled={isListening || isProcessing} onClick={startGuided} className={`flex-1 rounded-lg py-2 text-xs font-bold flex items-center justify-center gap-1 ${mode === "guided" ? "bg-blue-100 text-blue-800" : "bg-slate-100 text-slate-600"}`}><ListChecks className="w-4 h-4" /> خطوة بخطوة</button>
        </div>

        {mode === "guided" && (
          <div className="rounded-xl bg-blue-50 border border-blue-100 p-2.5 mb-2">
            <div className="flex items-center justify-between text-xs text-blue-800 font-bold">
              <span>الحقل {guidedIndex + 1} من {GUIDED_FIELDS.length}: {currentField.label}</span>
              <span>{Object.keys(guidedValues).length} / {GUIDED_FIELDS.length} مكتمل</span>
            </div>
            <p className="text-sm text-blue-950 mt-1">{currentField.prompt}</p>
            <div className="flex flex-wrap gap-1 mt-2">
              {GUIDED_FIELDS.map((field, index) => <span key={field.key} className={`text-[10px] px-2 py-1 rounded-full ${index < guidedIndex ? "bg-emerald-100 text-emerald-800" : index === guidedIndex ? "bg-blue-200 text-blue-900" : "bg-white text-slate-500"}`}>{field.label}</span>)}
            </div>
          </div>
        )}

        <div className="min-h-[36px] mb-2 px-3 py-1.5 bg-slate-100 rounded-xl text-xs text-slate-700 flex items-center gap-2">
          <span className="leading-relaxed break-words flex-1">{isProcessing ? "جاري تحليل الكلام وتجهيز مسودة للمراجعة..." : liveDisplay || (isListening ? "🎙️ جاري الاستماع... اضغط إيقاف عند انتهاء الحقل" : "اضغط ابدأ للتحدث")}</span>
          {(isListening || mode === "guided") && <button type="button" onClick={cancelRecording} className="text-rose-600 hover:bg-rose-100 p-1.5 rounded-lg shrink-0" title="إلغاء"><Trash className="w-4 h-4" /></button>}
        </div>

        <div className="flex items-center gap-3">
          <form onSubmit={handleManualSubmit} className="flex-1 flex gap-1.5">
            <input type="text" value={manualText} onChange={(event) => setManualText(event.target.value)} placeholder="أو اكتب بيانات الصنف هنا..." className="flex-1 min-w-0 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-blue-500 select-text" />
            <button type="submit" disabled={isProcessing || !manualText.trim()} className="bg-slate-800 text-white px-3.5 rounded-xl disabled:opacity-40"><Send className="w-4 h-4" /></button>
          </form>
          <button type="button" onClick={handleToggleMic} disabled={isProcessing} className={`h-14 px-5 rounded-full flex items-center justify-center gap-2 text-white font-bold shadow-md transition-all shrink-0 touch-manipulation ${isListening ? "bg-rose-600 ring-4 ring-rose-200" : "bg-blue-600 hover:bg-blue-700"}`}>
            {isProcessing ? <Loader2 className="w-6 h-6 animate-spin" /> : isListening ? <><Square className="w-5 h-5 fill-current" /><span className="text-xs">إيقاف الحقل</span></> : <><Mic className="w-6 h-6" /><span className="text-xs">{mode === "guided" ? "سجّل الحقل" : "ابدأ"}</span></>}
          </button>
        </div>
      </div>
    </div>
  );
}
