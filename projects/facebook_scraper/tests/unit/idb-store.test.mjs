import test from "node:test";
import assert from "node:assert/strict";
import {
  DB_NAME,
  DB_VERSION,
  STORE_NAME,
  createIdbStore,
  createMemoryMediaStore,
} from "../../extension/lib/idb-store.js";

function createFakeIndexedDb() {
  const databases = new Map();

  function makeRequest(executor) {
    const req = {
      result: undefined,
      error: null,
      onsuccess: null,
      onerror: null,
      onupgradeneeded: null,
      onblocked: null,
    };
    queueMicrotask(() => {
      try {
        executor(req);
      } catch (err) {
        req.error = err;
        req.onerror?.({ target: req });
      }
    });
    return req;
  }

  return {
    _databases: databases,
    open(name, version = 1) {
      const req = {
        result: undefined,
        error: null,
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
        onblocked: null,
      };
      queueMicrotask(() => {
        let dbEntry = databases.get(name);
        const needsUpgrade = !dbEntry || dbEntry.version < version;
        if (!dbEntry) {
          dbEntry = { name, version, stores: new Map() };
          databases.set(name, dbEntry);
        } else {
          dbEntry.version = version;
        }

        const dbHandle = {
          name,
          version,
          onversionchange: null,
          onclose: null,
          objectStoreNames: {
            contains(storeName) {
              return dbEntry.stores.has(storeName);
            },
          },
          createObjectStore(storeName, { keyPath }) {
            const records = new Map();
            dbEntry.stores.set(storeName, { keyPath, records });
            return {};
          },
          close() {
            dbHandle.onclose?.();
          },
          transaction(storeName, _mode) {
            const storeDef = dbEntry.stores.get(storeName);
            if (!storeDef) {
              throw new Error(`Object store '${storeName}' not found`);
            }
            const tx = {
              oncomplete: null,
              onerror: null,
              onabort: null,
              error: null,
              objectStore() {
                return {
                  put(record) {
                    return makeRequest((r) => {
                      const key = record[storeDef.keyPath];
                      storeDef.records.set(key, record);
                      r.result = key;
                      r.onsuccess?.({ target: r });
                    });
                  },
                  get(key) {
                    return makeRequest((r) => {
                      r.result = storeDef.records.get(key);
                      r.onsuccess?.({ target: r });
                    });
                  },
                  getKey(key) {
                    return makeRequest((r) => {
                      r.result = storeDef.records.has(key) ? key : undefined;
                      r.onsuccess?.({ target: r });
                    });
                  },
                  delete(key) {
                    return makeRequest((r) => {
                      storeDef.records.delete(key);
                      r.result = undefined;
                      r.onsuccess?.({ target: r });
                    });
                  },
                  getAllKeys() {
                    return makeRequest((r) => {
                      r.result = Array.from(storeDef.records.keys());
                      r.onsuccess?.({ target: r });
                    });
                  },
                  count() {
                    return makeRequest((r) => {
                      r.result = storeDef.records.size;
                      r.onsuccess?.({ target: r });
                    });
                  },
                  clear() {
                    return makeRequest((r) => {
                      storeDef.records.clear();
                      r.result = undefined;
                      r.onsuccess?.({ target: r });
                    });
                  },
                };
              },
            };
            queueMicrotask(() => {
              queueMicrotask(() => tx.oncomplete?.());
            });
            return tx;
          },
        };

        req.result = dbHandle;
        if (needsUpgrade) {
          req.onupgradeneeded?.({ target: req });
        }
        req.onsuccess?.({ target: req });
      });
      return req;
    },
  };
}

test("createMemoryMediaStore supports full CRUD lifecycle", async () => {
  const store = createMemoryMediaStore();
  const blob1 = new Blob([new Uint8Array([1, 2, 3, 4])], { type: "image/jpeg" });
  const blob2 = new Blob([new Uint8Array([5, 6])], { type: "video/mp4" });

  await store.putMedia("p001_img01", blob1, {
    post_id: "123",
    post_index: 1,
    relative_path: "media/images/post_001_123/img_01.jpg",
  });
  await store.putMedia("p001_vid01", blob2, { post_id: "123", post_index: 1 });

  assert.equal(await store.hasMedia("p001_img01"), true);
  assert.equal(await store.hasMedia("missing"), false);
  assert.equal(await store.countMedia(), 2);
  assert.deepEqual((await store.listMediaKeys()).sort(), ["p001_img01", "p001_vid01"]);

  const rec = await store.getMedia("p001_img01");
  assert.equal(rec.byte_size, 4);
  assert.equal(rec.mime_type, "image/jpeg");
  assert.equal((await store.getMediaBlob("p001_img01")).size, 4);

  await store.deleteMedia("p001_img01");
  assert.equal(await store.countMedia(), 1);

  await store.clearAllMedia();
  assert.equal(await store.countMedia(), 0);
});

test("createIdbStore creates fb_scraper_media_db/media_blobs and persists blobs via fake IndexedDB", async () => {
  const fakeIdb = createFakeIndexedDb();
  const store = createIdbStore({ indexedDB: fakeIdb });

  const blob = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: "image/jpeg" });
  const saved = await store.putMedia("p001_img01", blob, { post_id: "999", post_index: 1 });
  assert.equal(saved.media_id, "p001_img01");
  assert.equal(saved.byte_size, 4);

  const dbEntry = fakeIdb._databases.get(DB_NAME);
  assert.ok(dbEntry);
  assert.equal(dbEntry.version, DB_VERSION);
  assert.equal(dbEntry.stores.has(STORE_NAME), true);
  assert.equal(dbEntry.stores.get(STORE_NAME).keyPath, "media_id");

  assert.equal(await store.hasMedia("p001_img01"), true);
  assert.equal(await store.countMedia(), 1);
  assert.deepEqual(await store.listMediaKeys(), ["p001_img01"]);

  const loadedBlob = await store.getMediaBlob("p001_img01");
  assert.ok(loadedBlob);
  assert.equal(loadedBlob.size, 4);

  await store.deleteMedia("p001_img01");
  assert.equal(await store.hasMedia("p001_img01"), false);

  await store.putMedia("p002_img01", blob);
  await store.clearAllMedia();
  assert.equal(await store.countMedia(), 0);
  await store.close();
});

test("createIdbStore throws descriptive error when indexedDB is unavailable", async () => {
  const store = createIdbStore({ indexedDB: undefined });
  await assert.rejects(() => store.countMedia(), /IndexedDB is not available/);
});
