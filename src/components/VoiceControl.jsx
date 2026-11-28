import React, { useState, useEffect, useRef } from "react";
import { Mic, Square, Loader2, Send, Trash } from "lucide-react";

export default function VoiceControl({ onCommandSubmit, isProcessing }) {
  const [isListening, setIsListening] = useState(false);
  const [accumulatedText, setAccumulatedText] = useState("");
  const [interimText, setInterimText] = useState("");
  const [manualText, setManualText] = useState("");

  const recognitionRef = useRef(null);
  const isRecordingRef = useRef(false);
  const fullBufferRef = useRef("");
  const onSubmitRef = useRef(onCommandSubmit);

  useEffect(() => {
    onSubmitRef.current = onCommandSubmit;
  }, [onCommandSubmit]);

  useEffect(() => {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    const recognition = new SpeechRecognition();
    recognition.lang = "ar-SA";
    recognition.interimResults = true;
    recognition.continuous = false;

    recognition.onresult = (event) => {
      let currentInterim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const piece = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          fullBufferRef.current = `${fullBufferRef.current} ${piece}`.trim();
          setAccumulatedText(fullBufferRef.current);
          setInterimText("");
        } else {
          currentInterim += piece;
        }
      }
      if (currentInterim) {
        setInterimText(currentInterim);
      }
    };

    recognition.onend = () => {
      if (isRecordingRef.current) {
        setTimeout(() => {
          if (isRecordingRef.current) {
            try {
              recognition.start();
            } catch (error) {
              // قد يكون التعرف ما زال في طور الإغلاق؛ ستتم المحاولة عند onend التالي.
            }
          }
        }, 120);
      } else {
        setIsListening(false);
        setInterimText("");
        const finalPayload = fullBufferRef.current.trim();
        if (finalPayload) {
          onSubmitRef.current(finalPayload);
          fullBufferRef.current = "";
          setAccumulatedText("");
        }
      }
    };

    recognition.onerror = (event) => {
      if (event.error === "no-speech" || event.error === "aborted") {
        return;
      }
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        isRecordingRef.current = false;
        setIsListening(false);
        alert("يرجى السماح للمتصفح باستخدام الميكروفون من إعدادات الموقع.");
      }
    };

    recognitionRef.current = recognition;

    return () => {
      isRecordingRef.current = false;
      try {
        recognition.abort();
      } catch (error) {}
    };
  }, []);

  const handleToggleMic = (event) => {
    if (event) event.preventDefault();
    const recognition = recognitionRef.current;
    if (!recognition) {
      alert("متصفحك لا يدعم التعرف الصوتي، استخدم Google Chrome أو الإدخال النصي.");
      return;
    }

    if (isRecordingRef.current) {
      isRecordingRef.current = false;
      setIsListening(false);
      try {
        recognition.stop();
      } catch (error) {}
    } else {
      fullBufferRef.current = "";
      setAccumulatedText("");
      setInterimText("");
      isRecordingRef.current = true;
      setIsListening(true);
      try {
        recognition.start();
      } catch (error) {
        isRecordingRef.current = false;
        setIsListening(false);
        alert("تعذر بدء التسجيل. حاول مرة أخرى وتأكد من صلاحية الميكروفون.");
      }
    }
  };

  const handleCancelRecording = (event) => {
    if (event) event.preventDefault();
    isRecordingRef.current = false;
    fullBufferRef.current = "";
    setAccumulatedText("");
    setInterimText("");
    setIsListening(false);
    try {
      recognitionRef.current?.abort();
    } catch (error) {}
  };

  const handleManualSubmit = (event) => {
    event.preventDefault();
    if (!manualText.trim()) return;
    onSubmitRef.current(manualText.trim());
    setManualText("");
  };

  const liveDisplay = `${accumulatedText} ${interimText}`.trim();

  return (
    <div className="fixed bottom-0 inset-x-0 bg-white border-t border-slate-200 shadow-lg p-3 z-20 select-none">
      <div className="max-w-4xl mx-auto">
        <div className="min-h-[36px] mb-2 px-3 py-1.5 bg-slate-100 rounded-xl text-xs text-slate-700 flex items-center justify-between gap-2">
          <span className="leading-relaxed break-words flex-1">
            {isProcessing
              ? "جاري تحليل كل ما قلته وتسجيل الأصناف..."
              : liveDisplay ||
                (isListening
                  ? "🎙️ جاري الاستماع... تحدث براحتك واضغط إيقاف عند الانتهاء"
                  : "اضغط (ابدأ) لفتح الميكروفون")}
          </span>

          {isListening && (
            <button
              type="button"
              onClick={handleCancelRecording}
              className="text-rose-600 hover:bg-rose-100 p-1.5 rounded-lg shrink-0"
              title="إلغاء التسجيل"
            >
              <Trash className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-3">
          <form onSubmit={handleManualSubmit} className="flex-1 flex gap-1.5">
            <input
              type="text"
              value={manualText}
              onChange={(event) => setManualText(event.target.value)}
              placeholder="أو اكتب الأصناف هنا..."
              className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-blue-500 select-text"
            />
            <button
              type="submit"
              disabled={isProcessing || !manualText.trim()}
              className="bg-slate-800 text-white px-3.5 rounded-xl disabled:opacity-40"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>

          <button
            type="button"
            onClick={handleToggleMic}
            disabled={isProcessing}
            className={`h-14 px-5 rounded-full flex items-center justify-center gap-2 text-white font-bold shadow-md transition-all shrink-0 touch-manipulation ${
              isListening
                ? "bg-rose-600 ring-4 ring-rose-200"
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
