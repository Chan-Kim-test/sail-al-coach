const DB_NAME = 'sail_al_coach_durable_v1';
const STORE_NAME = 'kv';
const DB_VERSION = 1;

function getIndexedDbApi() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.indexedDB) {
      return globalThis.indexedDB;
    }
    if (typeof indexedDB !== 'undefined') {
      return indexedDB;
    }
  } catch {
    return null;
  }
  return null;
}

function openDb() {
  return new Promise((resolve) => {
    const idb = getIndexedDbApi();
    if (!idb) {
      resolve(null);
      return;
    }
    try {
      const req = idb.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        } catch {
          // Ignore upgrade errors cleanly
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbPut(key, value) {
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(value, key);
      tx.oncomplete = () => {
        try {
          db.close();
        } catch {}
        resolve(true);
      };
      tx.onerror = () => {
        try {
          db.close();
        } catch {}
        resolve(false);
      };
      tx.onabort = () => {
        try {
          db.close();
        } catch {}
        resolve(false);
      };
    } catch {
      try {
        db.close();
      } catch {}
      resolve(false);
    }
  });
}

export async function idbGet(key) {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const res = req.result === undefined ? null : req.result;
        try {
          db.close();
        } catch {}
        resolve(res);
      };
      req.onerror = () => {
        try {
          db.close();
        } catch {}
        resolve(null);
      };
    } catch {
      try {
        db.close();
      } catch {}
      resolve(null);
    }
  });
}

export async function idbGetAll(keys = []) {
  const db = await openDb();
  if (!db || !Array.isArray(keys) || keys.length === 0) return {};
  return new Promise((resolve) => {
    const out = {};
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      keys.forEach((k) => {
        try {
          const req = store.get(k);
          req.onsuccess = () => {
            if (req.result !== undefined) {
              out[k] = req.result;
            }
          };
        } catch {
          // Skip invalid key cleanly
        }
      });
      tx.oncomplete = () => {
        try {
          db.close();
        } catch {}
        resolve(out);
      };
      tx.onerror = () => {
        try {
          db.close();
        } catch {}
        resolve(out);
      };
      tx.onabort = () => {
        try {
          db.close();
        } catch {}
        resolve(out);
      };
    } catch {
      try {
        db.close();
      } catch {}
      resolve(out);
    }
  });
}

export async function getPersistentStorageStatus() {
  try {
    const storage = globalThis.navigator?.storage;
    if (!storage || typeof storage.persisted !== 'function') {
      return { supported: false, persisted: false };
    }
    const persisted = Boolean(await storage.persisted());
    return { supported: true, persisted };
  } catch {
    return { supported: false, persisted: false };
  }
}

export async function requestPersistentStorage() {
  try {
    const status = await getPersistentStorageStatus();
    if (!status.supported) {
      return { supported: false, persisted: false };
    }
    if (status.persisted) {
      return { supported: true, persisted: true };
    }
    const storage = globalThis.navigator?.storage;
    if (typeof storage.persist !== 'function') {
      return { supported: true, persisted: false };
    }
    const persisted = Boolean(await storage.persist());
    return { supported: true, persisted };
  } catch {
    return { supported: false, persisted: false };
  }
}
