import React, { useState, useEffect, useRef } from "react";
import { Mic, Square, Loader2, Send, Trash } from "lucide-react";

export default function VoiceControl({ onCommandSubmit, isProcessing }) {
  const [isListening, setIsListening] = useState(false);
  const [accumulatedText, setAccumulatedText] = useState("");
  const [interimText, setInterimText] = useState("");
  const [manualText, setManualText] = useState("");

  const recognitionRef = useRef(null);
  const userStoppedRef = useRef(true);
  const fullBufferRef = useRef("");

  useEffect(() => {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    const recognition = new SpeechRecognition();
    recognition.lang = "ar-SA";
    recognition.interimResults = true;
    recognition.continuous = true; // استمرار الاستماع دون توقف تلقائي

    recognition.onresult = (event) => {
      let currentInterim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const piece = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          fullBufferRef.current = `${fullBufferRef.current} ${piece}`.trim();
          setAccumulatedText(fullBufferRef.current);
        } else {
          currentInterim += piece;
        }
      }
      setInterimText(currentInterim);
    };

    recognition.onend = () => {
      // في أندرويد Chrome قد يتوقف المتصفح تلقائياً بعد صمت طويل؛
      // نعيد تشغيله فوراً طالما لم يضغط المستخدم زر الإيقاف بنفسه
      if (!userStoppedRef.current) {
        try {
          recognition.start();
        } catch (e) {}
      } else {
        setIsListening(false);
        setInterimText("");
        const finalPayload = fullBufferRef.current.trim();
        if (finalPayload) {
          onCommandSubmit(finalPayload);
          fullBufferRef.current = "";
          setAccumulatedText("");
        }
      }
    };

    recognition.onerror = (event) => {
      // تجاهل خطأ الصمت المؤقت (no-speech) ليواصل الاستماع حتى يوقفه المستخدم
      if (event.error === "no-speech") return;
      userStoppedRef.current = true;
      setIsListening(false);
    };

    recognitionRef.current = recognition;

    return () => {
      userStoppedRef.current = true;
      try {
        recognition.stop();
      } catch (e) {}
    };
  }, [onCommandSubmit]);

  const handleToggleMic = () => {
    const recognition = recognitionRef.current;
    if (!recognition) {
      alert("متصفحك لا يدعم التعرف الصوتي، استخدم Google Chrome أو الإدخال النصي.");
      return;
    }

    if (isListening) {
      // المستخدم أوقف التسجيل -> أرسل النص المتراكم للتحليل والرد
      userStoppedRef.current = true;
      recognition.stop();
    } else {
      // المستخدم بدأ التسجيل -> صفّر المخزن المؤقت وابدأ الاستماع المفتوح
      fullBufferRef.current = "";
      setAccumulatedText("");
      setInterimText("");
      userStoppedRef.current = false;
      try {
        recognition.start();
        setIsListening(true);
      } catch (e) {}
    }
  };

  const handleCancelRecording = () => {
    userStoppedRef.current = true;
    fullBufferRef.current = "";
    setAccumulatedText("");
    setInterimText("");
    setIsListening(false);
    try {
      recognitionRef.current?.stop();
    } catch (e) {}
  };

  const handleManualSubmit = (e) => {
    e.preventDefault();
    if (!manualText.trim()) return;
    onCommandSubmit(manualText.trim());
    setManualText("");
  };

  const liveDisplay = `${accumulatedText} ${interimText}`.trim();

  return (
    <div className="fixed bottom-0 inset-x-0 bg-white border-t border-slate-200 shadow-lg p-3 z-20">
      <div className="max-w-4xl mx-auto">
        {/* شريط عرض الكلام المتراكم أثناء التحدث */}
        <div className="min-h-[34px] mb-2 px-3 py-1.5 bg-slate-100 rounded-xl text-xs text-slate-700 flex items-center justify-between gap-2">
          <span className="leading-relaxed break-words flex-1">
            {isProcessing
              ? "جاري تحليل كل ما قلته وتسجيل الأصناف..."
              : liveDisplay ||
                (isListening
                  ? "🎙️ الميكروفون مفتوح... تحدث براحتك واضغط زر الإيقاف الأحمر عند الانتهاء"
                  : "اضغط زر الميكروفون الأزرق لبدء التحدث")}
          </span>

          {isListening && (
            <button
              onClick={handleCancelRecording}
              className="text-rose-600 hover:bg-rose-100 p-1 rounded-lg shrink-0"
              title="إلغاء التسجيل الحالي"
            >
              <Trash className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-3">
          {/* إدخال نصي بديل */}
          <form onSubmit={handleManualSubmit} className="flex-1 flex gap-1.5">
            <input
              type="text"
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
              placeholder="أو اكتب الأصناف هنا..."
              className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={isProcessing || !manualText.trim()}
              className="bg-slate-800 text-white px-3.5 rounded-xl disabled:opacity-40"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>

          {/* زر بدء / إيقاف التسجيل */}
          <button
            onClick={handleToggleMic}
            disabled={isProcessing}
            className={`h-14 px-5 rounded-full flex items-center justify-center gap-2 text-white font-bold shadow-md transition-all shrink-0 ${
              isListening
                ? "bg-rose-600 ring-4 ring-rose-200 animate-pulse"
                : "bg-blue-600 hover:bg-blue-700"
            }`}
          >
            {isProcessing ? (
              <Loader2 className="w-6 h-6 animate-spin" />
            ) : isListening ? (
              <>
                <Square className="w-5 h-5 fill-current" />
                <span className="text-xs">إيقاف وإرسال</span>
              </>
            ) : (
              <>
                <Mic className="w-6 h-6" />
                <span className="text-xs">ابدأ</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
