(function (global) {
  'use strict';

  const DB_NAME = 'VideoCutDB';
  const DB_VERSION = 1;
  const PREFS_KEY = 'videocut_prefs_v1';
  const WASM_CACHE_NAME = 'videocut-ffmpeg-v1';

  const Storage = {
    outputDirHandle: null,
    wasmCacheName: WASM_CACHE_NAME,
  };

  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in global)) {
        reject(new Error('IndexedDB não suportado neste navegador.'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains('projects')) {
          db.createObjectStore('projects', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('clips')) {
          const clipStore = db.createObjectStore('clips', { keyPath: 'id' });
          clipStore.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Erro ao abrir IndexedDB.'));
    });
    return dbPromise;
  }

  async function withStore(storeName, mode, callback) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const result = callback(store);
      tx.oncomplete = () => resolve(result && 'result' in result ? result.result : result);
      tx.onerror = () => reject(tx.error || new Error('Erro de transação no IndexedDB.'));
    });
  }

  /* ---------------- Preferences (localStorage) ---------------- */

  Storage.loadPreferences = function () {
    const defaults = {
      mode: 'fast',
      format: 'same',
      scale: 'original',
      removeAudio: false,
      saveToIndexedDB: true,
    };
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return defaults;
      return Object.assign(defaults, JSON.parse(raw));
    } catch {
      return defaults;
    }
  };

  Storage.savePreferences = function (prefs) {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore quota errors on localStorage
    }
  };

  /* ---------------- Projects (Trim & Segment State) ---------------- */

  Storage.saveProject = async function (fingerprint, data) {
    try {
      await withStore('projects', 'readwrite', (store) =>
        store.put({
          id: fingerprint,
          inTime: data.inTime,
          outTime: data.outTime,
          segments: data.segments || [],
          updatedAt: Date.now(),
        })
      );
    } catch (err) {
      console.warn('Não foi possível salvar projeto no IndexedDB:', err);
    }
  };

  Storage.loadProject = async function (fingerprint) {
    try {
      const db = await openDB();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('projects', 'readonly');
        const req = tx.objectStore('projects').get(fingerprint);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return null;
    }
  };

  /* ---------------- Saved Clips (IndexedDB Blobs) ---------------- */

  Storage.saveClip = async function (clip) {
    const record = {
      id: clip.id || `clip_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: clip.name,
      sourceName: clip.sourceName || '',
      duration: clip.duration || 0,
      size: clip.blob.size,
      mimeType: clip.mimeType || clip.blob.type || 'video/mp4',
      blob: clip.blob,
      createdAt: Date.now(),
    };
    await withStore('clips', 'readwrite', (store) => store.put(record));
    return record;
  };

  Storage.listClips = async function () {
    try {
      const db = await openDB();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('clips', 'readonly');
        const req = tx.objectStore('clips').getAll();
        req.onsuccess = () => {
          const rows = req.result || [];
          rows.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
          resolve(rows);
        };
        req.onerror = () => reject(req.error);
      });
    } catch {
      return [];
    }
  };

  Storage.deleteClip = async function (id) {
    await withStore('clips', 'readwrite', (store) => store.delete(id));
  };

  Storage.clearClips = async function () {
    await withStore('clips', 'readwrite', (store) => store.clear());
  };

  /* ---------------- File System Access API & Downloads ---------------- */

  Storage.supportsFileSystemAccess = function () {
    return (
      typeof global.showOpenFilePicker === 'function' ||
      typeof global.showDirectoryPicker === 'function'
    );
  };

  Storage.pickVideoFile = async function () {
    if (typeof global.showOpenFilePicker !== 'function') {
      return null;
    }
    const [handle] = await global.showOpenFilePicker({
      multiple: false,
      types: [
        {
          description: 'Arquivos de Vídeo',
          accept: {
            'video/*': ['.mp4', '.webm', '.mov', '.mkv', '.avi', '.m4v'],
          },
        },
      ],
    });
    if (!handle) return null;
    return await handle.getFile();
  };

  Storage.pickOutputDirectory = async function () {
    if (typeof global.showDirectoryPicker !== 'function') {
      throw new Error('Seu navegador não suporta seleção direta de pasta. Use Chrome ou Edge para esse recurso.');
    }
    const dirHandle = await global.showDirectoryPicker({ mode: 'readwrite' });
    Storage.outputDirHandle = dirHandle;
    return dirHandle;
  };

  Storage.clearOutputDirectory = function () {
    Storage.outputDirHandle = null;
  };

  Storage.saveBlobToDirectory = async function (dirHandle, filename, blob) {
    if (!dirHandle) return false;
    const perm = await dirHandle.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted') {
      const req = await dirHandle.requestPermission({ mode: 'readwrite' });
      if (req !== 'granted') {
        throw new Error('Permissão de escrita na pasta foi negada.');
      }
    }
    const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();
    return true;
  };

  Storage.saveBlobAs = async function (filename, blob, mimeType) {
    if (typeof global.showSaveFilePicker === 'function') {
      const ext = '.' + (global.VideoCut.Utils.getExtension(filename) || 'mp4');
      const handle = await global.showSaveFilePicker({
        suggestedName: filename,
        types: [
          {
            description: 'Arquivo de Mídia',
            accept: { [mimeType || 'video/mp4']: [ext] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return true;
    }
    Storage.triggerDownload(filename, blob);
    return false;
  };

  Storage.triggerDownload = function (filename, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  /* ---------------- Storage Quota & Cache Cleanup ---------------- */

  Storage.getStorageSummary = async function () {
    let usage = 0;
    let quota = 0;
    if (navigator.storage && typeof navigator.storage.estimate === 'function') {
      try {
        const est = await navigator.storage.estimate();
        usage = est.usage || 0;
        quota = est.quota || 0;
      } catch {
        // Ignore estimate errors
      }
    }

    let hasWasmCache = false;
    if ('caches' in global) {
      try {
        hasWasmCache = await caches.has(WASM_CACHE_NAME);
      } catch {
        hasWasmCache = false;
      }
    }

    return { usage, quota, hasWasmCache };
  };

  Storage.clearWasmCache = async function () {
    if ('caches' in global) {
      await caches.delete(WASM_CACHE_NAME);
    }
  };

  Storage.clearAllLocalData = async function () {
    await Storage.clearClips();
    await withStore('projects', 'readwrite', (store) => store.clear());
    await Storage.clearWasmCache();
    localStorage.removeItem(PREFS_KEY);
  };

  global.VideoCut = global.VideoCut || {};
  global.VideoCut.Storage = Storage;
})(window);
