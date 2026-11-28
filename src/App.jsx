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

// تطبيع النص العربي لتوحيد الحروف وإزالة التشكيل والتعريف والمسافات الزائدة.
function normalizeArabicText(text) {
  return String(text || "")
    .trim()
    .toLowerCase()
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/(^|\s)ال(?=\S)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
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

  // ترحيل البيانات من مفاتيح localStorage القديمة دون فقدها.
  async function loadWithLegacyKey(newKey, legacyKey, fallback) {
    const savedValue = await loadState(newKey, null);
    if (savedValue !== null && savedValue !== undefined) return savedValue;

    try {
      const legacyValue = localStorage.getItem(legacyKey);
      if (legacyValue !== null) {
        const parsedValue = JSON.parse(legacyValue);
        try {
          await saveState(newKey, parsedValue);
        } catch (error) {
          console.warn(`تعذر ترحيل المفتاح القديم ${legacyKey} إلى IndexedDB؛ سيتم استخدام النسخة القديمة مؤقتاً.`, error);
        }
        return parsedValue;
      }
    } catch (error) {
      console.warn(`تعذر قراءة المفتاح القديم: ${legacyKey}`, error);
    }

    return fallback;
  }

  useEffect(() => {
    let isMounted = true;

    async function initData() {
      try {
        const persistent = await requestPersistentStorage();
        if (!persistent) {
          console.warn("المتصفح لم يمنح التخزين الدائم؛ قد تخضع البيانات لسياسة المتصفح.");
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
 
  // حفظ أي صنف مسعّر في القائمة المرجعية ودمج الأسعار دون استبدال سعر محفوظ بقيمة صفرية.
  const upsertPricedItemsToCatalog = useCallback((entries) => {
    const pricedEntries = entries.filter(
      (entry) =>
        String(entry.item_name || "").trim() &&
        (Number(entry.purchase_price) > 0 || Number(entry.sale_price) > 0)
    );
    if (pricedEntries.length === 0) return;

    setCatalog((previousCatalog) => {
      const mergedCatalog = [...previousCatalog];
      pricedEntries.forEach((entry) => {
        const normalizedName = normalizeArabicText(entry.item_name);
        const normalizedUnit = normalizeArabicText(entry.unit || "حبة");
        const index = mergedCatalog.findIndex(
          (candidate) =>
            normalizeArabicText(candidate.item_name) === normalizedName &&
            normalizeArabicText(candidate.unit || "حبة") === normalizedUnit
        );
        const purchasePrice = Number(entry.purchase_price || 0);
        const salePrice = Number(entry.sale_price || 0);

        if (index >= 0) {
          const existing = mergedCatalog[index];
          mergedCatalog[index] = {
            ...existing,
            item_name: String(entry.item_name).trim(),
            unit: String(entry.unit || existing.unit || "حبة").trim(),
            purchase_price:
              purchasePrice > 0 ? purchasePrice : Number(existing.purchase_price || 0),
            sale_price: salePrice > 0 ? salePrice : Number(existing.sale_price || 0),
            expiry_date:
              String(entry.expiry_date || "").trim() || existing.expiry_date || "",
          };
        } else {
          mergedCatalog.unshift({
            id: crypto.randomUUID(),
            item_name: String(entry.item_name).trim(),
            unit: String(entry.unit || "حبة").trim(),
            purchase_price: purchasePrice,
            sale_price: salePrice,
            expiry_date: String(entry.expiry_date || "").trim(),
          });
        }
      });
      return mergedCatalog;
    });
  }, []);

  const handleImportCatalog = async (file) => {
    try {
      const imported = await parseCatalogFile(file);
      if (imported.length === 0) {
        alert("لم يتم العثور على أصناف صالحة في الملف.");
        return;
      }
      setCatalog((previousCatalog) => {
        const merged = [...previousCatalog];
        imported.forEach((entry) => {
          const exists = merged.some(
            (candidate) =>
              normalizeArabicText(candidate.item_name) === normalizeArabicText(entry.item_name) &&
              normalizeArabicText(candidate.unit || "حبة") === normalizeArabicText(entry.unit || "حبة")
          );
          if (exists) {
            const index = merged.findIndex(
              (candidate) =>
                normalizeArabicText(candidate.item_name) === normalizeArabicText(entry.item_name) &&
                normalizeArabicText(candidate.unit || "حبة") === normalizeArabicText(entry.unit || "حبة")
            );
            merged[index] = { ...merged[index], ...entry, id: merged[index].id || entry.id };
          } else {
            merged.push(entry);
          }
        });
        return merged;
      });
      alert(`تم استيراد ودمج ${imported.length} صنف في القائمة المرجعية.`);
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
    const normName = normalizeArabicText(name);
    const normUnit = normalizeArabicText(unit);
    return (
      catalog.find(
        (c) =>
          normalizeArabicText(c.item_name) === normName &&
          (!normUnit || normalizeArabicText(c.unit) === normUnit)
      ) || catalog.find((c) => normalizeArabicText(c.item_name) === normName)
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
          scopeContext,
          items
        );

        // جهّز الأصناف المسعّرة خارج محدث الحالة لتجنب الآثار الجانبية داخل setItems.
        const newlyPriced = actions
          .filter((action) => action.action === "add" || action.action === "update")
          .map((action) => {
            const matched = findCatalogMatch(action.item_name, action.unit);
            const itemName = matched
              ? matched.item_name
              : String(action.item_name || "").trim();
            const unit = String(action.unit || matched?.unit || "حبة").trim();
            const purchasePrice =
              Number(action.purchase_price) > 0
                ? Number(action.purchase_price)
                : Number(matched?.purchase_price || 0);
            const salePrice =
              Number(action.sale_price) > 0
                ? Number(action.sale_price)
                : Number(matched?.sale_price || 0);
            return {
              item_name: itemName,
              unit,
              purchase_price: purchasePrice,
              sale_price: salePrice,
              expiry_date:
                String(action.expiry_date || "").trim() || matched?.expiry_date || "",
            };
          })
          .filter((entry) => entry.item_name &&
            (entry.purchase_price > 0 || entry.sale_price > 0));

        if (newlyPriced.length > 0) {
          upsertPricedItemsToCatalog(newlyPriced);
        }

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
              : String(act.item_name || "").trim();
            const resolvedUnit = String(act.unit || matchedCatalog?.unit || "حبة").trim();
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
              String(act.expiry_date || "").trim() || matchedCatalog?.expiry_date || "";

            const normResolvedName = normalizeArabicText(resolvedName);
            const normResolvedUnit = normalizeArabicText(resolvedUnit);

            // المطابقة بالتطبيع تمنع تكرار الاسم بسبب اختلافات الكتابة العربية الشائعة.
            const existingIndex = updated.findIndex(
              (item) =>
                normalizeArabicText(item.item_name) === normResolvedName &&
                normalizeArabicText(item.unit) === normResolvedUnit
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
                const existingItem = updated[existingIndex];
                const mergedItem = {
                  ...existingItem,
                  counted_qty: Number(existingItem.counted_qty || 0) + qty,
                  purchase_price: pPrice || existingItem.purchase_price,
                  sale_price: sPrice || existingItem.sale_price,
                  expiry_date: expiryDate || existingItem.expiry_date,
                  updated_at: new Date().toISOString(),
                };
                updated.splice(existingIndex, 1);
                updated.unshift(mergedItem);
              } else if (normResolvedName) {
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
    [apiKey, catalog, scopeContext, items, upsertPricedItemsToCatalog]
  );

  const handleUpdateItem = (id, changes) => {
    const currentItem = items.find((item) => item.id === id);
    if (!currentItem) return;
    const updatedItem = {
      ...currentItem,
      ...changes,
      updated_at: new Date().toISOString(),
    };

    if (
      Number(updatedItem.purchase_price) > 0 ||
      Number(updatedItem.sale_price) > 0
    ) {
      upsertPricedItemsToCatalog([updatedItem]);
    }

    setItems((previousItems) =>
      previousItems.map((item) => (item.id === id ? updatedItem : item))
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
        catalogCount={catalog.length}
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
