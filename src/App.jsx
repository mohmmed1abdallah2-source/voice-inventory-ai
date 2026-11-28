import React, { useState, useEffect, useCallback } from "react";
import HeaderStats from "./components/HeaderStats";
import InventoryTable from "./components/InventoryTable";
import VoiceControl from "./components/VoiceControl";
import { parseVoiceCommand } from "./services/geminiService";
import { parseCatalogFile } from "./services/catalogService";
import {
  loadState,
  saveState,
  requestPersistentStorage,
} from "./services/storageService";

const ITEMS_KEY = "stocktake_items_db";
const CATALOG_KEY = "stocktake_catalog_db";
const SCOPE_KEY = "stocktake_scope_db";
const API_KEY = "gemini_api_key_db";

// ترحيل البيانات من مفاتيح localStorage القديمة دون فقدها.
async function loadWithLegacyKey(newKey, legacyKey, fallback) {
  const savedValue = await loadState(newKey, null);
  if (savedValue !== null && savedValue !== undefined) return savedValue;

  try {
    const legacyValue = localStorage.getItem(legacyKey);
    if (legacyValue !== null) {
      const parsedValue = JSON.parse(legacyValue);
      await saveState(newKey, parsedValue);
      return parsedValue;
    }
  } catch (error) {
    console.warn(`Could not migrate legacy key: ${legacyKey}`, error);
  }

  return fallback;
}

function speakConfirmation(text) {
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "ar-SA";
    utterance.rate = 1.2;
    window.speechSynthesis.speak(utterance);
  }
}

export default function App() {
  const [isLoaded, setIsLoaded] = useState(false);
  const [items, setItems] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [scopeContext, setScopeContext] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);

  // استرجاع البيانات قبل السماح بتشغيل عمليات الحفظ.
  useEffect(() => {
    let isMounted = true;

    async function initData() {
      try {
        const persistent = await requestPersistentStorage();
        if (!persistent) {
          console.warn("المتصفح لم يمنح التخزين الدائم؛ ستظل البيانات محفوظة محلياً لكن قد تخضع لسياسة المتصفح.");
        }

        const [savedItems, savedCatalog, savedScope, savedKey] = await Promise.all([
          loadWithLegacyKey(ITEMS_KEY, "stocktake_items_v3", []),
          loadWithLegacyKey(CATALOG_KEY, "stocktake_catalog_v3", []),
          loadWithLegacyKey(SCOPE_KEY, "stocktake_scope_v3", ""),
          loadWithLegacyKey(API_KEY, "gemini_api_key_v1", ""),
        ]);

        if (!isMounted) return;
        setItems(Array.isArray(savedItems) ? savedItems : []);
        setCatalog(Array.isArray(savedCatalog) ? savedCatalog : []);
        setScopeContext(typeof savedScope === "string" ? savedScope : "");
        setApiKey(typeof savedKey === "string" ? savedKey : "");
      } catch (error) {
        console.error("Failed to restore application data:", error);
        if (isMounted) {
          alert("تعذر استعادة بعض البيانات المحفوظة. تحقق من مساحة التخزين وإعدادات المتصفح.");
        }
      } finally {
        if (isMounted) setIsLoaded(true);
      }
    }

    initData();
    return () => {
      isMounted = false;
    };
  }, []);

  // لا يبدأ الحفظ إلا بعد اكتمال استرجاع البيانات.
  useEffect(() => {
    if (isLoaded) saveState(ITEMS_KEY, items).catch((error) => console.error(error));
  }, [items, isLoaded]);

  useEffect(() => {
    if (isLoaded) saveState(CATALOG_KEY, catalog).catch((error) => console.error(error));
  }, [catalog, isLoaded]);

  useEffect(() => {
    if (isLoaded) saveState(SCOPE_KEY, scopeContext).catch((error) => console.error(error));
  }, [scopeContext, isLoaded]);

  const handleSaveApiKey = (key) => {
    setApiKey(key);
    saveState(API_KEY, key).catch((error) => console.error(error));
  };

  const handleImportCatalog = async (file) => {
    try {
      const imported = await parseCatalogFile(file);
      if (imported.length === 0) {
        alert("لم يتم العثور على أصناف صالحة في الملف.");
        return;
      }
      setCatalog(imported);
      alert(`تم استيراد وحفظ ${imported.length} صنف بشكل دائم.`);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleClearCatalog = () => {
    if (confirm("هل تريد إزالة القائمة المرجعية المستوردة؟")) {
      setCatalog([]);
    }
  };

  const findCatalogMatch = (name, unit) => {
    const cleanName = name.trim().toLowerCase();
    const cleanUnit = (unit || "").trim().toLowerCase();
    return (
      catalog.find(
        (c) =>
          c.item_name.trim().toLowerCase() === cleanName &&
          (!cleanUnit || c.unit.trim().toLowerCase() === cleanUnit)
      ) || catalog.find((c) => c.item_name.trim().toLowerCase() === cleanName)
    );
  };

  const handleCommandSubmit = useCallback(
    async (spokenText) => {
      setIsProcessing(true);
      try {
        const actions = await parseVoiceCommand(
          spokenText,
          apiKey,
          catalog,
          scopeContext
        );

        setItems((prevItems) => {
          let updated = [...prevItems];

          actions.forEach((act) => {
            if (act.action === "delete_last") {
              updated.shift();
              return;
            }

            const matchedCatalog = findCatalogMatch(act.item_name, act.unit);
            const resolvedName = matchedCatalog
              ? matchedCatalog.item_name
              : act.item_name;
            const resolvedUnit = act.unit || matchedCatalog?.unit || "حبة";
            const qty = Number(act.counted_qty ?? act.quantity ?? 0);
            const pPrice =
              Number(act.purchase_price) > 0
                ? Number(act.purchase_price)
                : Number(matchedCatalog?.purchase_price || 0);
            const sPrice =
              Number(act.sale_price) > 0
                ? Number(act.sale_price)
                : Number(matchedCatalog?.sale_price || 0);
            const expiryDate =
              (act.expiry_date || "").trim() || matchedCatalog?.expiry_date || "";

            const existingIndex = updated.findIndex(
              (i) =>
                i.item_name.trim() === resolvedName.trim() &&
                i.unit.trim() === resolvedUnit.trim()
            );

            if (act.action === "delete" && existingIndex !== -1) {
              updated.splice(existingIndex, 1);
            } else if (act.action === "update" && existingIndex !== -1) {
              updated[existingIndex] = {
                ...updated[existingIndex],
                counted_qty: qty,
                purchase_price: pPrice || updated[existingIndex].purchase_price,
                sale_price: sPrice || updated[existingIndex].sale_price,
                expiry_date: expiryDate || updated[existingIndex].expiry_date,
                updated_at: new Date().toISOString(),
              };
            } else if (act.action === "add") {
              if (existingIndex !== -1) {
                updated[existingIndex] = {
                  ...updated[existingIndex],
                  counted_qty: Number(updated[existingIndex].counted_qty || 0) + qty,
                  purchase_price: pPrice || updated[existingIndex].purchase_price,
                  sale_price: sPrice || updated[existingIndex].sale_price,
                  expiry_date: expiryDate || updated[existingIndex].expiry_date,
                  updated_at: new Date().toISOString(),
                };
              } else {
                updated.unshift({
                  id: crypto.randomUUID(),
                  item_name: resolvedName,
                  unit: resolvedUnit,
                  counted_qty: qty,
                  purchase_price: pPrice,
                  sale_price: sPrice,
                  expiry_date: expiryDate,
                  updated_at: new Date().toISOString(),
                });
              }
            }
          });

          return updated;
        });

        if (actions.length > 0) {
          speakConfirmation(`تم تسجيل ${actions.length} صنف`);
        }
      } catch (error) {
        alert(error.message);
      } finally {
        setIsProcessing(false);
      }
    },
    [apiKey, catalog, scopeContext]
  );

  const handleUpdateItem = (id, changes) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, ...changes, updated_at: new Date().toISOString() }
          : item
      )
    );
  };

  const handleDeleteItem = (id) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleClearAll = () => {
    if (confirm("هل أنت متأكد من مسح جميع بيانات الجرد الحالية؟")) {
      setItems([]);
    }
  };

  if (!isLoaded) {
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-500 font-bold">
        جاري استعادة بيانات الجرد المحفوظة...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <HeaderStats
        items={items}
        scopeContext={scopeContext}
        onScopeContextChange={setScopeContext}
        catalogCount={catalog.length}
        onImportCatalog={handleImportCatalog}
        onClearCatalog={handleClearCatalog}
        onClearAll={handleClearAll}
        apiKey={apiKey}
        onSaveApiKey={handleSaveApiKey}
      />
      <InventoryTable
        items={items}
        onUpdateItem={handleUpdateItem}
        onDeleteItem={handleDeleteItem}
      />
      <VoiceControl onCommandSubmit={handleCommandSubmit} isProcessing={isProcessing} />
    </div>
  );
}
