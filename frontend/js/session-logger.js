/**
 * OpenCodeplug Session Logger
 * Client-side logging system using localStorage
 * No server storage - all data kept in browser
 */

class SessionLogger {
    constructor() {
        this.storageKey = 'opencodeplug_session_logs';
        this.maxLogEntries = 1000; // Prevent unlimited storage growth
        this.currentSession = this.generateSessionId();

        // Log levels
        this.levels = {
            DEBUG: { value: 0, name: 'DEBUG', color: '#6c757d' },
            INFO: { value: 1, name: 'INFO', color: '#17a2b8' },
            WARN: { value: 2, name: 'WARN', color: '#ffc107' },
            ERROR: { value: 3, name: 'ERROR', color: '#dc3545' },
            CRITICAL: { value: 4, name: 'CRITICAL', color: '#6f42c1' }
        };

        this.minLogLevel = this.levels.INFO; // Only Info and above by default

        this.initializeLogger();
    }

    /**
     * Generate unique session ID
     */
    generateSessionId() {
        return `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    }

    /**
     * Initialize logger and start new session
     */
    initializeLogger() {
        this.info('OpenCodeplug Session Started', {
            sessionId: this.currentSession,
            timestamp: new Date().toISOString(),
            userAgent: navigator.userAgent,
            url: window.location.href
        });

        console.log(`🔧 OpenCodeplug Session Logger initialized - Session: ${this.currentSession}`);
    }

    /**
     * Get all logs from localStorage
     */
    getLogs() {
        try {
            const logs = localStorage.getItem(this.storageKey);
            if (!logs) return [];
            try {
                return JSON.parse(logs);
            } catch (parseError) {
                /* keep the unreadable text so the next save does not destroy it */
                try { localStorage.setItem(this.storageKey + '.corrupt', logs); } catch (e) { /* storage full */ }
                throw parseError;
            }
        } catch (error) {
            console.error('Failed to retrieve logs:', error);
            return [];
        }
    }

    /**
     * Save logs to localStorage
     */
    saveLogs(logs) {
        try {
            // Limit number of stored entries to prevent unlimited growth
            if (logs.length > this.maxLogEntries) {
                logs = logs.slice(-this.maxLogEntries);
            }

            localStorage.setItem(this.storageKey, JSON.stringify(logs));
        } catch (error) {
            console.error('Failed to save logs:', error);

            // If storage is full, try to clear old entries and retry
            if (error.name === 'QuotaExceededError') {
                this.clearOldLogs();
                try {
                    localStorage.setItem(this.storageKey, JSON.stringify(logs.slice(-500)));
                } catch (retryError) {
                    console.error('Failed to save logs after cleanup:', retryError);
                }
            }
        }
    }

    /**
     * Add log entry
     */
    log(level, message, data = null) {
        // Check if log level meets minimum threshold
        if (level.value < this.minLogLevel.value) {
            return; // Skip logging below threshold
        }

        const logEntry = {
            id: `${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
            sessionId: this.currentSession,
            timestamp: new Date().toISOString(),
            level: level.name,
            message: message,
            data: data,
            url: window.location.href
        };

        // Add to storage
        const logs = this.getLogs();
        logs.push(logEntry);
        this.saveLogs(logs);

        // Also log to browser console with appropriate level
        const consoleMessage = `[${level.name}] ${message}`;
        switch (level.name) {
            case 'DEBUG':
                console.debug(consoleMessage, data);
                break;
            case 'INFO':
                console.info(consoleMessage, data);
                break;
            case 'WARN':
                console.warn(consoleMessage, data);
                break;
            case 'ERROR':
            case 'CRITICAL':
                console.error(consoleMessage, data);
                break;
            default:
                console.log(consoleMessage, data);
        }

        // Dispatch event for real-time log viewers
        window.dispatchEvent(new CustomEvent('logEntryAdded', {
            detail: logEntry
        }));
    }

    /**
     * Convenience methods for different log levels
     */
    debug(message, data = null) {
        this.log(this.levels.DEBUG, message, data);
    }

    info(message, data = null) {
        this.log(this.levels.INFO, message, data);
    }

    warn(message, data = null) {
        this.log(this.levels.WARN, message, data);
    }

    error(message, data = null) {
        this.log(this.levels.ERROR, message, data);
    }

    critical(message, data = null) {
        this.log(this.levels.CRITICAL, message, data);
    }

    /**
     * Get logs filtered by level, session, or date range
     */
    getFilteredLogs(options = {}) {
        let logs = this.getLogs();

        if (options.sessionId) {
            logs = logs.filter(log => log.sessionId === options.sessionId);
        }

        if (options.level) {
            const targetLevel = this.levels[options.level.toUpperCase()];
            if (targetLevel) {
                logs = logs.filter(log => {
                    const logLevel = this.levels[log.level];
                    return logLevel && logLevel.value >= targetLevel.value;
                });
            }
        }

        if (options.since) {
            const sinceDate = new Date(options.since);
            logs = logs.filter(log => new Date(log.timestamp) >= sinceDate);
        }

        if (options.until) {
            const untilDate = new Date(options.until);
            logs = logs.filter(log => new Date(log.timestamp) <= untilDate);
        }

        return logs.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    }

    /**
     * Get current session logs only
     */
    getCurrentSessionLogs() {
        return this.getFilteredLogs({ sessionId: this.currentSession });
    }

    /**
     * Clear old logs (keep last 30 days)
     */
    clearOldLogs() {
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

        const logs = this.getLogs();
        const recentLogs = logs.filter(log =>
            new Date(log.timestamp) > thirtyDaysAgo
        );

        this.saveLogs(recentLogs);
        this.info(`Cleared old logs - kept ${recentLogs.length} recent entries`);
    }

    /**
     * Clear all logs
     */
    clearAllLogs() {
        try {
            localStorage.removeItem(this.storageKey);
            this.info('All logs cleared');
            return true;
        } catch (error) {
            console.error('Failed to clear logs:', error);
            return false;
        }
    }

    /**
     * Export logs as JSON
     */
    exportLogs(options = {}) {
        const logs = this.getFilteredLogs(options);
        const exportData = {
            exportTimestamp: new Date().toISOString(),
            sessionId: this.currentSession,
            totalEntries: logs.length,
            logs: logs
        };

        return JSON.stringify(exportData, null, 2);
    }

    /**
     * Get storage usage info
     */
    getStorageInfo() {
        const logs = this.getLogs();
        const storageSize = new Blob([localStorage.getItem(this.storageKey) || '']).size;

        return {
            totalEntries: logs.length,
            currentSessionEntries: this.getCurrentSessionLogs().length,
            storageSizeBytes: storageSize,
            storageSizeKB: Math.round(storageSize / 1024 * 100) / 100,
            oldestEntry: logs.length > 0 ? logs[0].timestamp : null,
            newestEntry: logs.length > 0 ? logs[logs.length - 1].timestamp : null
        };
    }

    /**
     * Set minimum log level
     */
    setLogLevel(levelName) {
        const level = this.levels[levelName.toUpperCase()];
        if (level) {
            this.minLogLevel = level;
            this.info(`Log level changed to ${levelName.toUpperCase()}`);
        }
    }
}

// Create global logger instance
const sessionLogger = new SessionLogger();

// Add radio-specific logging methods
sessionLogger.radioConnected = function(portInfo = null) {
    this.info('Radio Connected', {
        event: 'radio_connected',
        portInfo: portInfo,
        timestamp: new Date().toISOString()
    });
};

sessionLogger.radioDisconnected = function(reason = null) {
    this.info('Radio Disconnected', {
        event: 'radio_disconnected',
        reason: reason,
        timestamp: new Date().toISOString()
    });
};

sessionLogger.radioError = function(error, context = null) {
    this.error('Radio Communication Error', {
        event: 'radio_error',
        error: error.message || error,
        stack: error.stack,
        context: context,
        timestamp: new Date().toISOString()
    });
};

sessionLogger.radioCommand = function(command, response = null) {
    this.debug('Radio Command', {
        event: 'radio_command',
        command: command,
        response: response,
        timestamp: new Date().toISOString()
    });
};

// Window cleanup
window.addEventListener('beforeunload', function() {
    sessionLogger.info('OpenCodeplug Session Ending', {
        sessionDuration: Date.now() - parseInt(sessionLogger.currentSession.split('_')[1])
    });
});

// Make available globally
window.sessionLogger = sessionLogger;

console.log('📊 OpenCodeplug Session Logger ready - accessible via window.sessionLogger');