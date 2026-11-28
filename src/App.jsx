import React, { useState, useEffect, useCallback } from "react";
import HeaderStats from "./components/HeaderStats";
import InventoryTable from "./components/InventoryTable";
import VoiceControl from "./components/VoiceControl";
import VoiceReview from "./components/VoiceReview";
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
  const [pendingActions, setPendingActions] = useState([]);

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
    const sameName = catalog.filter((candidate) =>
      normalizeArabicText(candidate.item_name) === normName
    );
    if (normUnit) {
      return sameName.find((candidate) =>
        normalizeArabicText(candidate.unit || "حبة") === normUnit
      ) || null;
    }
    return sameName.length === 1 ? sameName[0] : null;
  };

  // تحليل الصوت ينشئ مسودة فقط؛ لا يتم تعديل المخزون إلا بعد اعتماد المستخدم.
  const handleCommandSubmit = useCallback(
    async (spokenText) => {
      if (pendingActions.length) {
        alert("اعتمد المسودة الحالية أو ألغها قبل إدخال أصناف جديدة.");
        return;
      }
      setIsProcessing(true);
      try {
        const actions = await parseVoiceCommand(spokenText, apiKey, catalog, scopeContext, items);
        if (!actions.length) {
          throw new Error("لم أتعرف على صنف صالح. أعد ذكر اسم الصنف والكمية بوضوح.");
        }
        const drafts = actions.map((action, index) => ({
          ...action,
          review_id: `${Date.now()}-${index}`,
        }));
        setPendingActions(drafts);
        const spokenItems = drafts
          .filter((action) => ["add", "update"].includes(action.action))
          .slice(0, 3)
          .map((action) => `${action.item_name || "اسم غير واضح"}، الكمية ${action.counted_qty ?? "غير محددة"}، تكلفة الوحدة ${action.purchase_price ?? "غير محددة"}، الصلاحية ${action.expiry_date || "غير محددة"}`)
          .join(". ");
        speakConfirmation(`تم تحليل الكلام. راجع البيانات قبل الحفظ. ${spokenItems}${drafts.length > 3 ? ". راجع بقية الأصناف على الشاشة" : ""}`);
      } catch (error) {
        alert(error.message);
      } finally {
        setIsProcessing(false);
      }
    },
    [apiKey, catalog, scopeContext, items, pendingActions]
  );

  const handleConfirmReview = () => {
    if (!pendingActions.length) return;
    const actions = pendingActions;
    const pricedEntries = actions
      .filter((action) => ["add", "update"].includes(action.action))
      .map((action) => {
        const matched = findCatalogMatch(action.item_name, action.unit);
        return {
          item_name: matched?.item_name || String(action.item_name || "").trim(),
          unit: String(action.unit || matched?.unit || "").trim(),
          purchase_price: Number(action.purchase_price ?? matched?.purchase_price ?? 0),
          sale_price: Number(action.sale_price ?? matched?.sale_price ?? 0),
          expiry_date: String(action.expiry_date || ""),
        };
      })
      .filter((entry) => entry.item_name &&
        (entry.purchase_price > 0 || entry.sale_price > 0));
    if (pricedEntries.length) upsertPricedItemsToCatalog(pricedEntries);

    setItems((previousItems) => {
      let updated = [...previousItems];
      actions.forEach((action) => {
        if (action.action === "delete_last") {
          updated.shift();
          return;
        }
        const matchedCatalog = findCatalogMatch(action.item_name, action.unit);
        const resolvedName = matchedCatalog?.item_name || String(action.item_name || "").trim();
        const resolvedUnit = String(action.unit || matchedCatalog?.unit || "").trim();
        const expiryDate = String(action.expiry_date || "").trim();
        const normalizedName = normalizeArabicText(resolvedName);
        const normalizedUnit = normalizeArabicText(resolvedUnit);
        const normalizedExpiry = normalizeArabicText(expiryDate);

        // الإضافة لا تدمج دفعة مجهولة الصلاحية مع دفعة لها تاريخ معروف.
        const existingIndex = updated.findIndex((item) => {
          const sameProduct =
            normalizeArabicText(item.item_name) === normalizedName &&
            normalizeArabicText(item.unit) === normalizedUnit;
          if (!sameProduct) return false;
          if (action.action === "add") {
            return normalizeArabicText(item.expiry_date || "") === normalizedExpiry;
          }
          return !expiryDate ||
            normalizeArabicText(item.expiry_date || "") === normalizedExpiry;
        });

        if (action.action === "delete" && existingIndex !== -1) {
          updated.splice(existingIndex, 1);
          return;
        }

        const qty = action.counted_qty === null || action.counted_qty === undefined || action.counted_qty === ""
          ? null
          : Number(action.counted_qty ?? action.quantity);
        const purchasePriceProvided = action.purchase_price !== null && action.purchase_price !== undefined && action.purchase_price !== "";
        const salePriceProvided = action.sale_price !== null && action.sale_price !== undefined && action.sale_price !== "";
        const purchasePrice = purchasePriceProvided ? Number(action.purchase_price) : null;
        const salePrice = salePriceProvided ? Number(action.sale_price) : null;
        const location = String(action.location || "");
        const conditionNotes = String(action.condition_notes || "");

        if (action.action === "update" && existingIndex !== -1) {
          updated[existingIndex] = {
            ...updated[existingIndex],
            counted_qty: qty === null ? updated[existingIndex].counted_qty : qty,
            purchase_price: purchasePrice === null ? updated[existingIndex].purchase_price : purchasePrice,
            sale_price: salePrice === null ? updated[existingIndex].sale_price : salePrice,
            expiry_date: expiryDate || updated[existingIndex].expiry_date,
            location: location || updated[existingIndex].location || "",
            condition_notes: conditionNotes || updated[existingIndex].condition_notes || "",
            updated_at: new Date().toISOString(),
          };
        } else if (action.action === "add" && resolvedName) {
          if (existingIndex !== -1) {
            const existingItem = updated[existingIndex];
            updated[existingIndex] = {
              ...existingItem,
              counted_qty: Number(existingItem.counted_qty || 0) + qty,
              purchase_price: purchasePrice ?? existingItem.purchase_price,
              sale_price: salePrice ?? existingItem.sale_price,
              location: location || existingItem.location || "",
              condition_notes: conditionNotes || existingItem.condition_notes || "",
              updated_at: new Date().toISOString(),
            };
          } else {
            updated.unshift({
              id: crypto.randomUUID(),
              item_name: resolvedName,
              unit: resolvedUnit,
              counted_qty: qty,
              purchase_price: purchasePrice ?? Number(matchedCatalog?.purchase_price || 0),
              sale_price: salePrice ?? Number(matchedCatalog?.sale_price || 0),
              expiry_date: expiryDate,
              location,
              condition_notes: conditionNotes,
              updated_at: new Date().toISOString(),
            });
          }
        }
      });
      return updated;
    });

    setPendingActions([]);
    speakConfirmation(`تم اعتماد ${actions.length} عملية وحفظها في الجرد`);
  };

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
        catalog={catalog}
        catalogCount={catalog.length}
        scopeContext={scopeContext}
        onScopeContextChange={setScopeContext}
        onImportCatalog={handleImportCatalog}
        onClearCatalog={handleClearCatalog}
        onClearAll={handleClearAll}
        apiKey={apiKey}
        onSaveApiKey={handleSaveApiKey}
      />
      {pendingActions.length > 0 && (
        <VoiceReview
          actions={pendingActions}
          onChange={setPendingActions}
          onConfirm={handleConfirmReview}
          onCancel={() => setPendingActions([])}
          knownItems={[...catalog, ...items]}
          currentItems={items}
        />
      )}
      <InventoryTable
        items={items}
        onUpdateItem={handleUpdateItem}
        onDeleteItem={handleDeleteItem}
      />
      <VoiceControl onCommandSubmit={handleCommandSubmit} isProcessing={isProcessing || pendingActions.length > 0} />
    </div>
  );
}
