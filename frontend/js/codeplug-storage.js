/**
 * Professional Codeplug Storage System
 * IndexedDB + JSON with compression for optimal performance
 */

class CodeplugStorage {
    constructor() {
        this.dbName = 'OpenCodeplugCodeplugs';
        this.legacyDbName = 'AtCpsCodeplugs'; // name used before the rebrand
        this.dbVersion = 2; // Increased for new stores
        this.db = null;
        this.stores = {
            codeplugs: 'codeplugs',           // Saved codeplugs collection
            activeCodeplug: 'activeCodeplug', // Current working codeplug
            appState: 'appState',             // Application state and preferences
            draftChanges: 'draftChanges'      // Unsaved changes tracking
        };
    }

    /**
     * Initialize the database
     */
    async init() {
        await this.openDatabase();
        await this.migrateLegacyDatabase();
    }

    /**
     * Copy saved data from the pre-rebrand database into this one, once.
     * The old database is left in place as a backup. Skipped when the new database
     * already holds data or the browser cannot list databases.
     */
    async migrateLegacyDatabase() {
        if (typeof indexedDB.databases !== 'function') return;
        try {
            const names = (await indexedDB.databases()).map(d => d.name);
            if (!names.includes(this.legacyDbName)) return;
            const names2 = Object.values(this.stores);
            const hasData = await Promise.all(names2.map(n => this.countStore(this.db, n)));
            if (hasData.some(c => c > 0)) return;

            const legacy = await new Promise((resolve, reject) => {
                const req = indexedDB.open(this.legacyDbName);
                req.onerror = () => reject(req.error);
                req.onsuccess = () => resolve(req.result);
            });
            try {
                const present = names2.filter(n => legacy.objectStoreNames.contains(n));
                if (!present.length) return;
                const rows = await Promise.all(present.map(n => new Promise((resolve, reject) => {
                    const req = legacy.transaction(n, 'readonly').objectStore(n).getAll();
                    req.onerror = () => reject(req.error);
                    req.onsuccess = () => resolve(req.result);
                })));
                await new Promise((resolve, reject) => {
                    const tx = this.db.transaction(present, 'readwrite');
                    present.forEach((n, i) => rows[i].forEach(row => tx.objectStore(n).put(row)));
                    tx.oncomplete = resolve;
                    tx.onerror = () => reject(tx.error);
                    tx.onabort = () => reject(tx.error);
                });
                console.log('📦 Migrated saved codeplugs from the AT CPS database');
            } finally {
                legacy.close();
            }
        } catch (err) {
            console.warn('Legacy codeplug migration skipped:', err);
        }
    }

    countStore(db, storeName) {
        return new Promise((resolve, reject) => {
            const req = db.transaction(storeName, 'readonly').objectStore(storeName).count();
            req.onerror = () => reject(req.error);
            req.onsuccess = () => resolve(req.result);
        });
    }

    openDatabase() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(this.dbName, this.dbVersion);

            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
                this.db = request.result;
                resolve();
            };

            request.onupgradeneeded = (event) => {
                const db = event.target.result;

                // Create codeplug store (collection of saved codeplugs)
                if (!db.objectStoreNames.contains(this.stores.codeplugs)) {
                    const store = db.createObjectStore(this.stores.codeplugs, {
                        keyPath: 'id',
                        autoIncrement: true
                    });

                    // Create indexes for efficient searching
                    store.createIndex('name', 'name', { unique: false });
                    store.createIndex('timestamp', 'timestamp', { unique: false });
                    store.createIndex('radioModel', 'radioModel', { unique: false });
                }

                // Create active codeplug store (single current working codeplug)
                if (!db.objectStoreNames.contains(this.stores.activeCodeplug)) {
                    db.createObjectStore(this.stores.activeCodeplug, {
                        keyPath: 'type' // 'current', 'backup'
                    });
                }

                // Create application state store (UI preferences, settings)
                if (!db.objectStoreNames.contains(this.stores.appState)) {
                    db.createObjectStore(this.stores.appState, {
                        keyPath: 'key' // 'viewState', 'preferences', 'filters'
                    });
                }

                // Create draft changes store (unsaved modifications)
                if (!db.objectStoreNames.contains(this.stores.draftChanges)) {
                    db.createObjectStore(this.stores.draftChanges, {
                        keyPath: 'viewName' // 'channel', 'contacts', 'zones'
                    });
                }
            };
        });
    }

    /**
     * Save codeplug to IndexedDB
     * @param {Object} codeplugData - The codeplug JSON data
     * @param {string} name - Optional name for the codeplug
     * @param {boolean} compress - Whether to compress the data (default: true)
     */
    async saveCodeplug(codeplugData, name = null, compress = true) {
        if (!this.db) await this.init();

        const codeplugName = name || `Codeplug_${new Date().toISOString().split('T')[0]}_${Date.now()}`;

        // Prepare storage object
        const storageObject = {
            name: codeplugName,
            timestamp: new Date().toISOString(),
            radioModel: codeplugData.metadata?.radio_model || 'Unknown',
            firmwareVersion: codeplugData.metadata?.firmware_version || 'Unknown',
            originalSize: JSON.stringify(codeplugData).length,
            compressed: compress,
            data: compress ? await this.compressData(codeplugData) : codeplugData
        };

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([this.stores.codeplugs], 'readwrite');
            const store = transaction.objectStore(this.stores.codeplugs);
            const request = store.add(storageObject);

            request.onsuccess = () => {
                console.log(`💾 Codeplug saved: ${codeplugName} (${this.formatBytes(storageObject.originalSize)})`);
                resolve({
                    id: request.result,
                    name: codeplugName,
                    size: storageObject.originalSize,
                    compressed: compress
                });
            };

            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Load codeplug from IndexedDB
     * @param {number} id - Codeplug ID
     */
    async loadCodeplug(id) {
        if (!this.db) await this.init();

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([this.stores.codeplugs], 'readonly');
            const store = transaction.objectStore(this.stores.codeplugs);
            const request = store.get(id);

            request.onsuccess = async () => {
                if (request.result) {
                    const stored = request.result;
                    let data;
                    try {
                        data = stored.compressed ?
                            await this.decompressData(stored.data) :
                            stored.data;
                    } catch (error) {
                        reject(error);
                        return;
                    }

                    console.log(`📖 Codeplug loaded: ${stored.name}`);
                    resolve({
                        id: stored.id,
                        name: stored.name,
                        timestamp: stored.timestamp,
                        radioModel: stored.radioModel,
                        data: data
                    });
                } else {
                    reject(new Error('Codeplug not found'));
                }
            };

            request.onerror = () => reject(request.error);
        });
    }

    /**
     * List all stored codeplugs
     */
    async listCodeplugs() {
        if (!this.db) await this.init();

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([this.stores.codeplugs], 'readonly');
            const store = transaction.objectStore(this.stores.codeplugs);
            const request = store.getAll();

            request.onsuccess = () => {
                const codeplugs = request.result.map(item => ({
                    id: item.id,
                    name: item.name,
                    timestamp: item.timestamp,
                    radioModel: item.radioModel,
                    firmwareVersion: item.firmwareVersion,
                    size: item.originalSize,
                    compressed: item.compressed,
                    formattedSize: this.formatBytes(item.originalSize),
                    channels: item.data.channels?.length || 0,
                    contacts: item.data.contacts?.length || 0
                }));

                resolve(codeplugs.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)));
            };

            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Delete codeplug
     * @param {number} id - Codeplug ID
     */
    async deleteCodeplug(id) {
        if (!this.db) await this.init();

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([this.stores.codeplugs], 'readwrite');
            const store = transaction.objectStore(this.stores.codeplugs);
            const request = store.delete(id);

            request.onsuccess = () => {
                console.log(`🗑️ Codeplug deleted: ID ${id}`);
                resolve();
            };

            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Get storage statistics
     */
    async getStorageStats() {
        const codeplugs = await this.listCodeplugs();
        const totalSize = codeplugs.reduce((sum, cp) => sum + cp.size, 0);
        const totalChannels = codeplugs.reduce((sum, cp) => sum + cp.channels, 0);
        const totalContacts = codeplugs.reduce((sum, cp) => sum + cp.contacts, 0);

        return {
            totalCodeplugs: codeplugs.length,
            totalSize: totalSize,
            formattedSize: this.formatBytes(totalSize),
            totalChannels: totalChannels,
            totalContacts: totalContacts,
            averageSize: codeplugs.length > 0 ? Math.round(totalSize / codeplugs.length) : 0
        };
    }

    /**
     * Active Codeplug Management
     * Single working codeplug that represents current radio data
     */
    async setActiveCodeplug(codeplugData, source = 'manual') {
        if (!this.db) await this.init();

        const activeData = {
            type: 'current',
            timestamp: new Date().toISOString(),
            source: source, // 'radio', 'file', 'new', 'manual', 'storage'
            metadata: {
                radioModel: codeplugData.metadata?.radio_model || 'Unknown',
                channelCount: codeplugData.channels?.length || 0,
                contactCount: codeplugData.contacts?.length || 0,
                originalSize: JSON.stringify(codeplugData).length
            },
            data: codeplugData
        };

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([this.stores.activeCodeplug], 'readwrite');
            const store = transaction.objectStore(this.stores.activeCodeplug);
            const request = store.put(activeData);

            request.onsuccess = () => {
                console.log(`📻 Active codeplug set from ${source}:`, activeData.metadata);
                resolve(activeData);
            };

            request.onerror = () => reject(request.error);
        });
    }

    async getActiveCodeplug() {
        if (!this.db) await this.init();

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([this.stores.activeCodeplug], 'readonly');
            const store = transaction.objectStore(this.stores.activeCodeplug);
            const request = store.get('current');

            request.onsuccess = () => {
                if (request.result) {
                    console.log('📖 Active codeplug loaded:', request.result.metadata);
                    resolve(request.result);
                } else {
                    resolve(null);
                }
            };

            request.onerror = () => reject(request.error);
        });
    }

    async clearActiveCodeplug() {
        if (!this.db) await this.init();

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([this.stores.activeCodeplug], 'readwrite');
            const store = transaction.objectStore(this.stores.activeCodeplug);
            const request = store.delete('current');

            request.onsuccess = () => {
                console.log('🗑️ Active codeplug cleared');
                resolve();
            };

            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Application State Management
     * UI preferences, view states, filters, etc.
     */
    async setAppState(key, state) {
        if (!this.db) await this.init();

        const stateData = {
            key: key,
            timestamp: new Date().toISOString(),
            data: state
        };

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([this.stores.appState], 'readwrite');
            const store = transaction.objectStore(this.stores.appState);
            const request = store.put(stateData);

            request.onsuccess = () => {
                resolve(stateData);
            };

            request.onerror = () => reject(request.error);
        });
    }

    async getAppState(key) {
        if (!this.db) await this.init();

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([this.stores.appState], 'readonly');
            const store = transaction.objectStore(this.stores.appState);
            const request = store.get(key);

            request.onsuccess = () => {
                resolve(request.result ? request.result.data : null);
            };

            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Draft Changes Management
     * Track unsaved modifications per view
     */
    async saveDraft(viewName, changes, metadata = {}) {
        if (!this.db) await this.init();

        const draftData = {
            viewName: viewName,
            timestamp: new Date().toISOString(),
            metadata: metadata,
            changes: changes
        };

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([this.stores.draftChanges], 'readwrite');
            const store = transaction.objectStore(this.stores.draftChanges);
            const request = store.put(draftData);

            request.onsuccess = () => {
                console.log(`💾 Draft saved for ${viewName}:`, Object.keys(changes).length, 'changes');
                resolve(draftData);
            };

            request.onerror = () => reject(request.error);
        });
    }

    async loadDraft(viewName) {
        if (!this.db) await this.init();

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([this.stores.draftChanges], 'readonly');
            const store = transaction.objectStore(this.stores.draftChanges);
            const request = store.get(viewName);

            request.onsuccess = () => {
                if (request.result) {
                    console.log(`📖 Draft loaded for ${viewName}:`, Object.keys(request.result.changes).length, 'changes');
                    resolve(request.result);
                } else {
                    resolve(null);
                }
            };

            request.onerror = () => reject(request.error);
        });
    }

    async clearDraft(viewName) {
        if (!this.db) await this.init();

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([this.stores.draftChanges], 'readwrite');
            const store = transaction.objectStore(this.stores.draftChanges);
            const request = store.delete(viewName);

            request.onsuccess = () => {
                console.log(`🗑️ Draft cleared for ${viewName}`);
                resolve();
            };

            request.onerror = () => reject(request.error);
        });
    }

    async getAllDrafts() {
        if (!this.db) await this.init();

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([this.stores.draftChanges], 'readonly');
            const store = transaction.objectStore(this.stores.draftChanges);
            const request = store.getAll();

            request.onsuccess = () => {
                resolve(request.result);
            };

            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Compress JSON data using gzip-like algorithm
     */
    async compressData(data) {
        try {
            const jsonString = JSON.stringify(data);
            const stream = new CompressionStream('gzip');
            const writer = stream.writable.getWriter();
            const reader = stream.readable.getReader();

            const written = writer.write(new TextEncoder().encode(jsonString)).then(() => writer.close());
            written.catch(() => {}); // a stream error surfaces from the read loop below

            const chunks = [];
            let result;
            do {
                result = await reader.read();
                if (result.value) chunks.push(result.value);
            } while (!result.done);
            await written;

            const compressed = new Uint8Array(chunks.reduce((acc, chunk) => acc + chunk.length, 0));
            let offset = 0;
            for (const chunk of chunks) {
                compressed.set(chunk, offset);
                offset += chunk.length;
            }

            console.log(`🗜️ Compressed ${this.formatBytes(jsonString.length)} → ${this.formatBytes(compressed.length)} (${Math.round((1 - compressed.length / jsonString.length) * 100)}% saved)`);
            return compressed;
        } catch (error) {
            console.warn('Compression failed, storing uncompressed:', error);
            return data;
        }
    }

    /**
     * Decompress data
     */
    async decompressData(compressedData) {
        try {
            if (!(compressedData instanceof Uint8Array)) {
                return compressedData; // Already decompressed
            }

            const stream = new DecompressionStream('gzip');
            const writer = stream.writable.getWriter();
            const reader = stream.readable.getReader();

            const written = writer.write(compressedData).then(() => writer.close());
            written.catch(() => {}); // a stream error surfaces from the read loop below

            const chunks = [];
            let result;
            do {
                result = await reader.read();
                if (result.value) chunks.push(result.value);
            } while (!result.done);
            await written;

            const decompressed = new Uint8Array(chunks.reduce((acc, chunk) => acc + chunk.length, 0));
            let offset = 0;
            for (const chunk of chunks) {
                decompressed.set(chunk, offset);
                offset += chunk.length;
            }

            const jsonString = new TextDecoder().decode(decompressed);
            return JSON.parse(jsonString);
        } catch (error) {
            console.error('Decompression failed:', error);
            throw new Error('Saved codeplug could not be decompressed: ' + error.message);
        }
    }

    /**
     * Format bytes to human readable
     */
    formatBytes(bytes) {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }

    /**
     * Export codeplug as downloadable JSON file
     */
    async exportCodeplug(id, filename = null) {
        const codeplug = await this.loadCodeplug(id);
        const exportData = {
            ...codeplug.data,
            exportInfo: {
                exportedBy: 'OpenCodeplug',
                exportTimestamp: new Date().toISOString(),
                originalName: codeplug.name,
                originalTimestamp: codeplug.timestamp
            }
        };

        const blob = new Blob([JSON.stringify(exportData, null, 2)], {
            type: 'application/json'
        });
        const url = URL.createObjectURL(blob);

        const link = document.createElement('a');
        link.href = url;
        link.download = filename || `${codeplug.name}.json`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        URL.revokeObjectURL(url);
        console.log(`📁 Codeplug exported: ${link.download}`);
    }
}

// Create global instance
window.codeplugStorage = new CodeplugStorage();

console.log('💾 Professional Codeplug Storage System loaded');