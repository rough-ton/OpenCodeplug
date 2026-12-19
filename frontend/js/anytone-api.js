/**
 * AnyTone CPS API Client
 * Professional radio programming interface using Python backend
 * Handles complete codeplug reading and JSON data management
 */

class AnyToneAPI {
    constructor() {
        // Override with window.AT_CPS_API (e.g. 'http://host:5001/api'). Otherwise use
        // the page origin on 5001 (backend) or 5002 (Docker 5002:5001 mapping), and
        // http://localhost:5001 for any other server (legacy 8001, file://, etc).
        const { origin, port } = window.location;
        const backendServesUI = port === '5001' || port === '5002';
        this.baseURL = window.AT_CPS_API ||
            (backendServesUI ? origin : 'http://localhost:5001') + '/api';
        this.connected = false;
        this.currentCodeplug = null;
    }

    /**
     * Get available radio ports
     */
    async getRadioPorts() {
        try {
            const response = await fetch(`${this.baseURL}/radio/ports`);
            const data = await response.json();

            if (window.sessionLogger) {
                sessionLogger.info(`Found ${data.ports?.length || 0} potential radio ports`);
            }

            return data;
        } catch (error) {
            if (window.sessionLogger) {
                sessionLogger.error('Failed to get radio ports', { error: error.message });
            }
            throw new Error(`Failed to get radio ports: ${error.message}`);
        }
    }

    /**
     * Connect to radio
     */
    async connectRadio(port, baudrate = 9600) {
        try {
            const response = await fetch(`${this.baseURL}/radio/connect`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ port, baudrate })
            });

            const data = await response.json();

            if (response.ok) {
                this.connected = true;
                if (window.sessionLogger) {
                    sessionLogger.info(`Connected to radio on port ${port}`, { baudrate });
                }
                return data;
            } else {
                throw new Error(data.error || 'Connection failed');
            }
        } catch (error) {
            if (window.sessionLogger) {
                sessionLogger.error('Radio connection failed', { port, error: error.message });
            }
            throw error;
        }
    }

    /**
     * Disconnect from radio
     */
    async disconnectRadio() {
        try {
            const response = await fetch(`${this.baseURL}/radio/disconnect`, {
                method: 'POST'
            });

            const data = await response.json();
            this.connected = false;

            if (window.sessionLogger) {
                sessionLogger.info('Radio disconnected');
            }

            return data;
        } catch (error) {
            if (window.sessionLogger) {
                sessionLogger.error('Radio disconnect failed', { error: error.message });
            }
            throw error;
        }
    }

    /**
     * Get radio connection status
     */
    async getRadioStatus() {
        try {
            const response = await fetch(`${this.baseURL}/radio/status`);
            const data = await response.json();

            this.connected = data.connected;
            return data;
        } catch (error) {
            console.warn('Failed to get radio status:', error);
            return { connected: false, port: null };
        }
    }

    /**
     * Read complete codeplug from radio
     */
    async readCodeplug(progressCallback) {
        try {
            if (window.sessionLogger) {
                sessionLogger.info('Starting complete codeplug read via Python backend');
            }

            // Start the read operation
            const response = await fetch(`${this.baseURL}/radio/read`, {
                method: 'POST'
            });

            if (!response.ok) {
                const errorData = await response.json();
                throw new Error(errorData.error || 'Codeplug read failed');
            }

            const data = await response.json();

            if (data.success) {
                this.currentCodeplug = data.codeplug;

                if (window.sessionLogger) {
                    sessionLogger.info('Complete codeplug read successful', {
                        channels: data.codeplug.channels?.length || 0,
                        contacts: data.codeplug.contacts?.length || 0,
                        filename: data.filename
                    });
                }

                return data;
            } else {
                throw new Error('Codeplug read returned unsuccessful result');
            }

        } catch (error) {
            if (window.sessionLogger) {
                sessionLogger.error('Codeplug read failed', { error: error.message });
            }
            throw error;
        }
    }

    /**
     * List available codeplug files
     */
    async listCodeplugs() {
        try {
            const response = await fetch(`${this.baseURL}/codeplugs`);
            const data = await response.json();
            return data;
        } catch (error) {
            console.error('Failed to list codeplugs:', error);
            return { codeplugs: [] };
        }
    }

    /**
     * Load specific codeplug file
     */
    async loadCodeplug(filename) {
        try {
            const response = await fetch(`${this.baseURL}/codeplugs/${filename}`);

            if (!response.ok) {
                throw new Error('Codeplug file not found');
            }

            const codeplug = await response.json();
            this.currentCodeplug = codeplug;

            if (window.sessionLogger) {
                sessionLogger.info(`Loaded codeplug: ${filename}`, {
                    channels: codeplug.channels?.length || 0,
                    contacts: codeplug.contacts?.length || 0
                });
            }

            return codeplug;
        } catch (error) {
            if (window.sessionLogger) {
                sessionLogger.error('Failed to load codeplug', { filename, error: error.message });
            }
            throw error;
        }
    }

    /**
     * Get current codeplug data
     */
    getCurrentCodeplug() {
        return this.currentCodeplug;
    }

    /**
     * Get channels from current codeplug
     */
    getChannels() {
        return this.currentCodeplug?.channels || [];
    }

    /**
     * Get contacts from current codeplug
     */
    getContacts() {
        return this.currentCodeplug?.contacts || [];
    }

    /**
     * Get zones from current codeplug
     */
    getZones() {
        return this.currentCodeplug?.zones || [];
    }

    /**
     * Get settings from current codeplug
     */
    getSettings() {
        return this.currentCodeplug?.settings || {};
    }

    /**
     * Get codeplug metadata
     */
    getMetadata() {
        return this.currentCodeplug?.metadata || {};
    }
}

// Global API instance
const anytoneAPI = new AnyToneAPI();

// Make available globally
window.anytoneAPI = anytoneAPI;

// Initialize and check connection status
document.addEventListener('DOMContentLoaded', function() {
    // Check radio status on startup
    anytoneAPI.getRadioStatus().then(status => {
        console.log('🔌 Radio status:', status);

        if (window.radioSerial && window.radioSerial.updateConnectionStatus) {
            window.radioSerial.updateConnectionStatus(status.connected);
        }
    });
});

console.log('🚀 AnyTone API Client ready - Professional radio programming interface');