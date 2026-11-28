export const DB_NAME = "fb_scraper_media_db";
export const DB_VERSION = 1;
export const STORE_NAME = "media_blobs";

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB request failed"));
  });
}

function transactionToPromise(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction error"));
    tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
  });
}

function normalizeRecord(mediaId, blob, meta = {}) {
  if (!mediaId || typeof mediaId !== "string") {
    throw new TypeError("mediaId must be a non-empty string");
  }
  if (!blob) {
    throw new TypeError("blob is required");
  }
  return {
    media_id: mediaId,
    blob,
    mime_type: meta.mime_type || blob.type || "application/octet-stream",
    byte_size: meta.byte_size ?? blob.size ?? 0,
    post_id: meta.post_id ?? null,
    post_index: meta.post_index ?? null,
    relative_path: meta.relative_path ?? null,
    created_at: meta.created_at || new Date().toISOString(),
  };
}

export function createIdbStore({
  indexedDB = globalThis.indexedDB,
  dbName = DB_NAME,
  dbVersion = DB_VERSION,
  storeName = STORE_NAME,
} = {}) {
  let dbPromise = null;

  async function openDb() {
    if (!indexedDB || typeof indexedDB.open !== "function") {
      throw new Error("IndexedDB is not available in this environment");
    }
    if (dbPromise) {
      return dbPromise;
    }

    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(dbName, dbVersion);

      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(storeName)) {
          db.createObjectStore(storeName, { keyPath: "media_id" });
        }
      };

      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        db.onclose = () => {
          dbPromise = null;
        };
        resolve(db);
      };

      req.onerror = () => {
        dbPromise = null;
        reject(req.error || new Error(`Failed to open IndexedDB '${dbName}'`));
      };

      req.onblocked = () => {
        dbPromise = null;
        reject(new Error(`IndexedDB '${dbName}' open was blocked`));
      };
    });

    return dbPromise;
  }

  async function putMedia(mediaId, blob, meta = {}) {
    const record = normalizeRecord(mediaId, blob, meta);
    const db = await openDb();
    const tx = db.transaction(storeName, "readwrite");
    const txDone = transactionToPromise(tx);
    const store = tx.objectStore(storeName);
    const req = store.put(record);
    await Promise.all([requestToPromise(req), txDone]);
    return {
      media_id: record.media_id,
      mime_type: record.mime_type,
      byte_size: record.byte_size,
      post_id: record.post_id,
      post_index: record.post_index,
      relative_path: record.relative_path,
      created_at: record.created_at,
    };
  }

  async function getMedia(mediaId) {
    if (!mediaId) return null;
    const db = await openDb();
    const tx = db.transaction(storeName, "readonly");
    const txDone = transactionToPromise(tx);
    const store = tx.objectStore(storeName);
    const [result] = await Promise.all([requestToPromise(store.get(mediaId)), txDone]);
    return result || null;
  }

  async function getMediaBlob(mediaId) {
    const record = await getMedia(mediaId);
    return record?.blob || null;
  }

  async function hasMedia(mediaId) {
    if (!mediaId) return false;
    const db = await openDb();
    const tx = db.transaction(storeName, "readonly");
    const txDone = transactionToPromise(tx);
    const store = tx.objectStore(storeName);
    if (typeof store.getKey === "function") {
      const [key] = await Promise.all([requestToPromise(store.getKey(mediaId)), txDone]);
      return key !== undefined;
    }
    const [record] = await Promise.all([requestToPromise(store.get(mediaId)), txDone]);
    return Boolean(record);
  }

  async function deleteMedia(mediaId) {
    if (!mediaId) return;
    const db = await openDb();
    const tx = db.transaction(storeName, "readwrite");
    const txDone = transactionToPromise(tx);
    const store = tx.objectStore(storeName);
    const req = store.delete(mediaId);
    await Promise.all([requestToPromise(req), txDone]);
  }

  async function listMediaKeys() {
    const db = await openDb();
    const tx = db.transaction(storeName, "readonly");
    const txDone = transactionToPromise(tx);
    const store = tx.objectStore(storeName);
    const [keys] = await Promise.all([requestToPromise(store.getAllKeys()), txDone]);
    return Array.isArray(keys) ? keys.map(String) : [];
  }

  async function countMedia() {
    const db = await openDb();
    const tx = db.transaction(storeName, "readonly");
    const txDone = transactionToPromise(tx);
    const store = tx.objectStore(storeName);
    const [count] = await Promise.all([requestToPromise(store.count()), txDone]);
    return Number(count) || 0;
  }

  async function clearAllMedia() {
    const db = await openDb();
    const tx = db.transaction(storeName, "readwrite");
    const txDone = transactionToPromise(tx);
    const store = tx.objectStore(storeName);
    const req = store.clear();
    await Promise.all([requestToPromise(req), txDone]);
  }

  async function close() {
    if (!dbPromise) return;
    try {
      const db = await dbPromise;
      db.close();
    } finally {
      dbPromise = null;
    }
  }

  return {
    putMedia,
    getMedia,
    getMediaBlob,
    hasMedia,
    deleteMedia,
    listMediaKeys,
    countMedia,
    clearAllMedia,
    close,
  };
}

export function createMemoryMediaStore() {
  const store = new Map();

  return {
    async putMedia(mediaId, blob, meta = {}) {
      const record = normalizeRecord(mediaId, blob, meta);
      store.set(mediaId, record);
      return {
        media_id: record.media_id,
        mime_type: record.mime_type,
        byte_size: record.byte_size,
        post_id: record.post_id,
        post_index: record.post_index,
        relative_path: record.relative_path,
        created_at: record.created_at,
      };
    },
    async getMedia(mediaId) {
      return store.get(mediaId) || null;
    },
    async getMediaBlob(mediaId) {
      return store.get(mediaId)?.blob || null;
    },
    async hasMedia(mediaId) {
      return store.has(mediaId);
    },
    async deleteMedia(mediaId) {
      store.delete(mediaId);
    },
    async listMediaKeys() {
      return Array.from(store.keys());
    },
    async countMedia() {
      return store.size;
    },
    async clearAllMedia() {
      store.clear();
    },
    async close() {},
  };
}

let defaultStore = null;

function getDefaultStore() {
  if (!defaultStore) {
    defaultStore = createIdbStore();
  }
  return defaultStore;
}

export async function putMedia(mediaId, blob, meta = {}) {
  return getDefaultStore().putMedia(mediaId, blob, meta);
}

export async function getMedia(mediaId) {
  return getDefaultStore().getMedia(mediaId);
}

export async function getMediaBlob(mediaId) {
  return getDefaultStore().getMediaBlob(mediaId);
}

export async function hasMedia(mediaId) {
  return getDefaultStore().hasMedia(mediaId);
}

export async function deleteMedia(mediaId) {
  return getDefaultStore().deleteMedia(mediaId);
}

export async function listMediaKeys() {
  return getDefaultStore().listMediaKeys();
}

export async function countMedia() {
  return getDefaultStore().countMedia();
}

export async function clearAllMedia() {
  return getDefaultStore().clearAllMedia();
}
