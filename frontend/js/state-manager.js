/**
 * Unified State Management System
 * Central state management with event-driven updates for OpenCodeplug
 * Provides single source of truth and automatic persistence
 */

class StateManager extends EventTarget {
    constructor(storage) {
        super();
        this.storage = storage || window.codeplugStorage;

        // Application state
        this.state = {
            // Active codeplug data
            activeCodeplug: null,

            // UI state
            currentView: null,
            selectedItems: {},
            filters: {},

            // Application preferences
            preferences: {
                autoSave: true,
                autoSaveInterval: 30000, // 30 seconds
                theme: 'default',
                showAdvanced: false
            },

            // Change tracking
            isDirty: false,
            lastSaved: null,
            changeCount: 0
        };

        // Auto-save timer
        this.autoSaveTimer = null;
        this.initialized = false;

        console.log('🔧 StateManager initialized');
    }

    /**
     * Initialize state manager - load saved state
     */
    async init() {
        if (this.initialized) return;

        try {
            // Load active codeplug
            const activeCodeplug = await this.storage.getActiveCodeplug();
            if (activeCodeplug) {
                this.state.activeCodeplug = activeCodeplug.data;
                this.state.lastSaved = activeCodeplug.timestamp;
                console.log('📻 Active codeplug loaded into state');
            }

            // Load application preferences
            const preferences = await this.storage.getAppState('preferences');
            if (preferences) {
                this.state.preferences = { ...this.state.preferences, ...preferences };
                console.log('⚙️ Preferences loaded');
            }

            // Load UI state
            const uiState = await this.storage.getAppState('uiState');
            if (uiState) {
                this.state.currentView = uiState.currentView;
                this.state.filters = uiState.filters || {};
                console.log('🖥️ UI state loaded');
            }

            // Setup auto-save if enabled
            if (this.state.preferences.autoSave) {
                this.startAutoSave();
            }

            this.initialized = true;
            this.notifyStateChange('initialized', this.state);
            console.log('✅ StateManager initialization complete');

        } catch (error) {
            console.error('❌ StateManager initialization failed:', error);
            this.initialized = true; // Continue with defaults
        }
    }

    /**
     * Set active codeplug data
     */
    async setActiveCodeplug(codeplugData, source = 'manual') {
        try {
            // Save to storage
            await this.storage.setActiveCodeplug(codeplugData, source);

            // Update state
            this.state.activeCodeplug = codeplugData;
            this.state.lastSaved = new Date().toISOString();
            this.state.isDirty = false;
            this.state.changeCount = 0;

            console.log(`📻 Active codeplug updated from ${source}`);
            this.notifyStateChange('activeCodeplugChanged', {
                codeplug: codeplugData,
                source: source
            });

            // Clear any existing drafts since we have fresh data
            await this.clearAllDrafts();

        } catch (error) {
            console.error('❌ Failed to set active codeplug:', error);
            throw error;
        }
    }

    /**
     * Get active codeplug data
     */
    getActiveCodeplug() {
        return this.state.activeCodeplug;
    }

    /**
     * Update channels in active codeplug
     */
    async updateChannels(channelUpdates) {
        if (!this.state.activeCodeplug) {
            throw new Error('No active codeplug to update');
        }

        // Ensure channels array exists
        if (!this.state.activeCodeplug.channels) {
            this.state.activeCodeplug.channels = [];
        }

        // Apply updates
        for (const update of channelUpdates) {
            if (update.action === 'add') {
                this.state.activeCodeplug.channels.push(update.data);
            } else if (update.action === 'update') {
                const index = this.state.activeCodeplug.channels.findIndex(ch => ch.number === update.channelNumber);
                if (index !== -1) {
                    this.state.activeCodeplug.channels[index] = { ...this.state.activeCodeplug.channels[index], ...update.data };
                }
            } else if (update.action === 'delete') {
                const index = this.state.activeCodeplug.channels.findIndex(ch => ch.number === update.channelNumber);
                if (index !== -1) {
                    this.state.activeCodeplug.channels.splice(index, 1);
                }
            }
        }

        this.markDirty();

        // Save draft changes
        await this.storage.saveDraft('channels', channelUpdates, {
            channelCount: this.state.activeCodeplug.channels.length,
            updateCount: channelUpdates.length
        });

        console.log(`📻 Updated ${channelUpdates.length} channels`);
        this.notifyStateChange('channelsUpdated', {
            updates: channelUpdates,
            totalChannels: this.state.activeCodeplug.channels.length
        });
    }

    /**
     * Update contacts in active codeplug
     */
    async updateContacts(contactUpdates) {
        if (!this.state.activeCodeplug) {
            throw new Error('No active codeplug to update');
        }

        // Ensure contacts array exists
        if (!this.state.activeCodeplug.contacts) {
            this.state.activeCodeplug.contacts = [];
        }

        // Apply updates (similar logic to channels)
        for (const update of contactUpdates) {
            if (update.action === 'add') {
                this.state.activeCodeplug.contacts.push(update.data);
            } else if (update.action === 'update') {
                const index = this.state.activeCodeplug.contacts.findIndex(ct => ct.id === update.contactId);
                if (index !== -1) {
                    this.state.activeCodeplug.contacts[index] = { ...this.state.activeCodeplug.contacts[index], ...update.data };
                }
            } else if (update.action === 'delete') {
                const index = this.state.activeCodeplug.contacts.findIndex(ct => ct.id === update.contactId);
                if (index !== -1) {
                    this.state.activeCodeplug.contacts.splice(index, 1);
                }
            }
        }

        this.markDirty();

        // Save draft changes
        await this.storage.saveDraft('contacts', contactUpdates, {
            contactCount: this.state.activeCodeplug.contacts.length,
            updateCount: contactUpdates.length
        });

        console.log(`📞 Updated ${contactUpdates.length} contacts`);
        this.notifyStateChange('contactsUpdated', {
            updates: contactUpdates,
            totalContacts: this.state.activeCodeplug.contacts.length
        });
    }

    /**
     * Save current state to storage (commit all changes)
     */
    async saveToStorage() {
        if (!this.state.activeCodeplug) {
            throw new Error('No active codeplug to save');
        }

        try {
            // Save active codeplug
            await this.storage.setActiveCodeplug(this.state.activeCodeplug, 'stateManager');

            // Clear drafts since we've saved
            await this.clearAllDrafts();

            // Update state
            this.state.isDirty = false;
            this.state.lastSaved = new Date().toISOString();
            this.state.changeCount = 0;

            console.log('💾 State saved to storage');
            this.notifyStateChange('stateSaved', { timestamp: this.state.lastSaved });

        } catch (error) {
            console.error('❌ Failed to save state:', error);
            throw error;
        }
    }

    /**
     * Update UI state
     */
    async updateUIState(updates) {
        // Update local state
        if (updates.currentView !== undefined) {
            this.state.currentView = updates.currentView;
        }
        if (updates.filters !== undefined) {
            this.state.filters = { ...this.state.filters, ...updates.filters };
        }
        if (updates.selectedItems !== undefined) {
            this.state.selectedItems = { ...this.state.selectedItems, ...updates.selectedItems };
        }

        // Save to storage
        const uiState = {
            currentView: this.state.currentView,
            filters: this.state.filters,
            selectedItems: this.state.selectedItems
        };

        await this.storage.setAppState('uiState', uiState);

        this.notifyStateChange('uiStateUpdated', updates);
    }

    /**
     * Update preferences
     */
    async updatePreferences(updates) {
        this.state.preferences = { ...this.state.preferences, ...updates };

        // Save to storage
        await this.storage.setAppState('preferences', this.state.preferences);

        // Update auto-save if changed
        if (updates.autoSave !== undefined) {
            if (updates.autoSave) {
                this.startAutoSave();
            } else {
                this.stopAutoSave();
            }
        }

        this.notifyStateChange('preferencesUpdated', this.state.preferences);
    }

    /**
     * Mark state as dirty (has unsaved changes)
     */
    markDirty() {
        this.state.isDirty = true;
        this.state.changeCount++;
        this.notifyStateChange('stateChanged', { isDirty: true, changeCount: this.state.changeCount });
    }

    /**
     * Get state information
     */
    getState() {
        return { ...this.state };
    }

    /**
     * Check if there are unsaved changes
     */
    isDirty() {
        return this.state.isDirty;
    }

    /**
     * Auto-save functionality
     */
    startAutoSave() {
        if (this.autoSaveTimer) {
            clearInterval(this.autoSaveTimer);
        }

        this.autoSaveTimer = setInterval(async () => {
            if (this.state.isDirty && this.state.activeCodeplug) {
                try {
                    await this.saveToStorage();
                    console.log('🔄 Auto-save completed');
                } catch (error) {
                    console.error('❌ Auto-save failed:', error);
                }
            }
        }, this.state.preferences.autoSaveInterval);

        console.log(`🔄 Auto-save started (${this.state.preferences.autoSaveInterval / 1000}s interval)`);
    }

    stopAutoSave() {
        if (this.autoSaveTimer) {
            clearInterval(this.autoSaveTimer);
            this.autoSaveTimer = null;
            console.log('⏹️ Auto-save stopped');
        }
    }

    /**
     * Clear all draft changes
     */
    async clearAllDrafts() {
        try {
            const drafts = await this.storage.getAllDrafts();
            for (const draft of drafts) {
                await this.storage.clearDraft(draft.viewName);
            }
            console.log('🗑️ All drafts cleared');
        } catch (error) {
            console.error('❌ Failed to clear drafts:', error);
        }
    }

    /**
     * Notify listeners of state changes
     */
    notifyStateChange(eventType, data) {
        const event = new CustomEvent(eventType, {
            detail: {
                type: eventType,
                data: data,
                timestamp: new Date().toISOString()
            }
        });

        this.dispatchEvent(event);

        // Also dispatch to document for global listeners
        document.dispatchEvent(new CustomEvent(`stateManager:${eventType}`, {
            detail: {
                type: eventType,
                data: data,
                timestamp: new Date().toISOString()
            }
        }));
    }

    /**
     * Cleanup
     */
    destroy() {
        this.stopAutoSave();
        console.log('🔧 StateManager destroyed');
    }
}

// Create global instance
window.stateManager = new StateManager();

console.log('🔧 State Management System loaded');