const DB_NAME = "YemenStocktakeDB";
const DB_VERSION = 1;
const STORE_NAME = "app_state";

function openDB() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("IndexedDB غير مدعوم في هذا المتصفح."));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// يطلب من المتصفح الاحتفاظ ببيانات التطبيق عند ضغط مساحة التخزين.
export async function requestPersistentStorage() {
  if (!navigator.storage?.persist) return false;

  try {
    return await navigator.storage.persist();
  } catch (error) {
    console.warn("Persistent storage request failed:", error);
    return false;
  }
}

export async function saveState(key, value) {
  // نسخة احتياطية سريعة في localStorage.
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.warn("localStorage backup failed:", error);
  }

  // النسخة الأساسية في IndexedDB.
  let db;
  try {
    db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted."));
    });
  } catch (error) {
    console.error("IndexedDB save error:", error);
    throw error;
  } finally {
    db?.close();
  }
}

export async function loadState(key, fallback) {
  let db;
  try {
    db = await openDB();
    const idbValue = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const request = tx.objectStore(STORE_NAME).get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    if (idbValue !== undefined && idbValue !== null) {
      return idbValue;
    }
  } catch (error) {
    console.warn("IndexedDB load error; trying localStorage:", error);
  } finally {
    db?.close();
  }

  // الرجوع إلى النسخة الاحتياطية عند تعذر IndexedDB أو عدم وجود المفتاح.
  try {
    const storedValue = localStorage.getItem(key);
    if (storedValue !== null) return JSON.parse(storedValue);
  } catch (error) {
    console.warn("localStorage restore error:", error);
  }

  return fallback;
}
