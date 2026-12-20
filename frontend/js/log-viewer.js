/**
 * OpenCodeplug Log Viewer
 * Display session logs in a modal dialog
 */

class LogViewer {
    constructor() {
        this.isOpen = false;
        this.refreshInterval = null;
        this.currentFilter = 'INFO';
        this.autoScroll = true;
        this.onNewLogEntry = (event) => this.handleNewLogEntry(event);
    }

    /**
     * Show the log viewer modal
     */
    show() {
        if (this.isOpen) return;

        this.createModal();
        this.isOpen = true;

        // Start auto-refresh
        this.refreshInterval = setInterval(() => {
            if (this.isOpen) {
                this.refreshLogs();
            }
        }, 2000);

        // Listen for new log entries
        window.addEventListener('logEntryAdded', this.onNewLogEntry);
    }

    /**
     * Hide the log viewer modal
     */
    hide() {
        const modal = document.getElementById('log-viewer-modal');
        if (modal) modal.remove();

        const backdrop = document.getElementById('log-viewer-backdrop');
        if (backdrop) backdrop.remove();

        document.body.classList.remove('modal-open');

        if (this.refreshInterval) {
            clearInterval(this.refreshInterval);
            this.refreshInterval = null;
        }

        window.removeEventListener('logEntryAdded', this.onNewLogEntry);
        this.isOpen = false;
    }

    /**
     * Create the modal HTML
     */
    createModal() {
        const modalHTML = `
            <div id="log-viewer-modal" class="modal fade" tabindex="-1" role="dialog" style="display: block;">
                <div class="modal-dialog modal-lg" role="document">
                    <div class="modal-content">
                        <div class="modal-header">
                            <button type="button" class="close" onclick="logViewer.hide()" aria-label="Close">
                                <span aria-hidden="true">&times;</span>
                            </button>
                            <h4 class="modal-title">
                                <i class="fas fa-list-alt"></i> OpenCodeplug Session Log
                            </h4>
                        </div>
                        <div class="modal-body" style="max-height: 500px; padding: 0;">
                            <!-- Log Controls -->
                            <div class="panel panel-default" style="margin: 0; border: none; border-radius: 0;">
                                <div class="panel-body" style="padding: 10px 15px; border-bottom: 1px solid #ddd;">
                                    <div class="row">
                                        <div class="col-sm-3">
                                            <select id="log-level-filter" class="form-control input-sm" onchange="logViewer.setFilter(this.value)">
                                                <option value="DEBUG">Debug & Above</option>
                                                <option value="INFO" selected>Info & Above</option>
                                                <option value="WARN">Warnings & Above</option>
                                                <option value="ERROR">Errors Only</option>
                                            </select>
                                        </div>
                                        <div class="col-sm-2">
                                            <label class="checkbox-inline">
                                                <input type="checkbox" id="auto-scroll-check" checked onchange="logViewer.setAutoScroll(this.checked)">
                                                Auto-scroll
                                            </label>
                                        </div>
                                        <div class="col-sm-7 text-right">
                                            <button class="btn btn-default btn-sm" onclick="logViewer.refreshLogs()">
                                                <i class="fas fa-sync"></i> Refresh
                                            </button>
                                            <button class="btn btn-info btn-sm" onclick="logViewer.exportLogs()">
                                                <i class="fas fa-download"></i> Export
                                            </button>
                                            <button class="btn btn-warning btn-sm" onclick="logViewer.clearLogs()">
                                                <i class="fas fa-trash"></i> Clear
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <!-- Log Content -->
                            <div id="log-content" style="height: 400px; overflow-y: auto; padding: 10px; font-family: 'Courier New', monospace; font-size: 12px; background: #f8f9fa;">
                                <div class="text-center text-muted" style="padding: 20px;">
                                    <i class="fas fa-spinner fa-spin"></i> Loading logs...
                                </div>
                            </div>
                        </div>
                        <div class="modal-footer">
                            <div class="row">
                                <div class="col-sm-6 text-left">
                                    <small class="text-muted" id="log-stats">
                                        Loading statistics...
                                    </small>
                                </div>
                                <div class="col-sm-6 text-right">
                                    <button type="button" class="btn btn-default" onclick="logViewer.hide()">Close</button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <div id="log-viewer-backdrop" class="modal-backdrop fade in"></div>
        `;

        document.body.insertAdjacentHTML('beforeend', modalHTML);

        // Load initial logs
        setTimeout(() => this.refreshLogs(), 100);
    }

    /**
     * Refresh the log display
     */
    refreshLogs() {
        if (!window.sessionLogger) {
            this.showError('Session logger not available');
            return;
        }

        const logs = sessionLogger.getFilteredLogs({ level: this.currentFilter });
        const logContent = document.getElementById('log-content');
        const logStats = document.getElementById('log-stats');

        if (!logs.length) {
            logContent.innerHTML = `
                <div class="text-center text-muted" style="padding: 20px;">
                    <i class="fas fa-inbox"></i><br>
                    No logs found for current filter level
                </div>
            `;
        } else {
            logContent.innerHTML = this.formatLogs(logs);

            // Auto-scroll to bottom if enabled
            if (this.autoScroll) {
                logContent.scrollTop = logContent.scrollHeight;
            }
        }

        // Update statistics
        const stats = sessionLogger.getStorageInfo();
        logStats.innerHTML = `
            Session: ${stats.currentSessionEntries} entries |
            Total: ${stats.totalEntries} entries |
            Storage: ${stats.storageSizeKB} KB
        `;
    }

    /**
     * Format logs for display
     */
    formatLogs(logs) {
        return logs.map(log => {
            const timestamp = new Date(log.timestamp).toLocaleString();
            const levelColor = this.getLevelColor(log.level);
            const isCurrentSession = log.sessionId === sessionLogger.currentSession;

            let dataDisplay = '';
            if (log.data) {
                dataDisplay = `
                    <div style="margin-left: 20px; color: #666; font-size: 11px;">
                        ${this.formatLogData(log.data)}
                    </div>
                `;
            }

            return `
                <div style="margin-bottom: 8px; padding: 4px; border-left: 3px solid ${levelColor}; ${isCurrentSession ? 'background: #fff;' : 'background: #f1f1f1;'}">
                    <div style="display: flex; align-items: center;">
                        <span style="color: ${levelColor}; font-weight: bold; width: 60px;">[${log.level}]</span>
                        <span style="color: #666; font-size: 11px; width: 140px;">${timestamp}</span>
                        <span style="flex: 1;">${this.escapeHtml(log.message)}</span>
                        ${isCurrentSession ? '<span style="color: #28a745; font-size: 10px;">●</span>' : ''}
                    </div>
                    ${dataDisplay}
                </div>
            `;
        }).join('');
    }

    /**
     * Format log data object for display
     */
    formatLogData(data) {
        if (typeof data === 'string') {
            return this.escapeHtml(data);
        }

        if (typeof data === 'object') {
            try {
                return Object.entries(data)
                    .map(([key, value]) => {
                        if (typeof value === 'object') {
                            return this.escapeHtml(`${key}: ${JSON.stringify(value)}`);
                        }
                        return this.escapeHtml(`${key}: ${value}`);
                    })
                    .join(' | ');
            } catch (e) {
                return this.escapeHtml(JSON.stringify(data));
            }
        }

        return this.escapeHtml(String(data));
    }

    /**
     * Get color for log level
     */
    getLevelColor(level) {
        const colors = {
            'DEBUG': '#6c757d',
            'INFO': '#17a2b8',
            'WARN': '#ffc107',
            'ERROR': '#dc3545',
            'CRITICAL': '#6f42c1'
        };
        return colors[level] || '#333';
    }

    /**
     * Escape HTML characters
     */
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    /**
     * Show error message
     */
    showError(message) {
        const logContent = document.getElementById('log-content');
        if (logContent) {
            logContent.innerHTML = `
                <div class="text-center text-danger" style="padding: 20px;">
                    <i class="fas fa-exclamation-triangle"></i><br>
                    ${message}
                </div>
            `;
        }
    }

    /**
     * Set log level filter
     */
    setFilter(level) {
        this.currentFilter = level;
        this.refreshLogs();
    }

    /**
     * Set auto-scroll behavior
     */
    setAutoScroll(enabled) {
        this.autoScroll = enabled;
    }

    /**
     * Handle new log entry
     */
    handleNewLogEntry(event) {
        if (this.isOpen) {
            // Small delay to allow for DOM updates
            setTimeout(() => this.refreshLogs(), 100);
        }
    }

    /**
     * Export logs
     */
    exportLogs() {
        if (!window.sessionLogger) return;

        const logs = sessionLogger.exportLogs({ level: this.currentFilter });
        const blob = new Blob([logs], { type: 'application/json' });
        const url = URL.createObjectURL(blob);

        const link = document.createElement('a');
        link.href = url;
        link.download = `opencodeplug_session_logs_${new Date().toISOString().split('T')[0]}.json`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        URL.revokeObjectURL(url);

        if (window.sessionLogger) {
            sessionLogger.info('Session logs exported');
        }
    }

    /**
     * Clear logs
     */
    clearLogs() {
        if (!window.sessionLogger) return;

        if (confirm('Are you sure you want to clear all session logs?\n\nThis action cannot be undone.')) {
            sessionLogger.clearAllLogs();
            this.refreshLogs();
        }
    }
}

// Create global instance
const logViewer = new LogViewer();

// Make it available globally
window.logViewer = logViewer;

console.log('📋 OpenCodeplug Log Viewer ready - accessible via Help > Log');