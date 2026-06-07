/**
 * AnyTone Radio Manager V2
 * Professional radio programming using Python backend and JSON codeplugs
 * Replaces the old JavaScript-only approach with proven anytone-flash-tools protocol
 */

class RadioManagerV2 {
    constructor() {
        this.api = window.anytoneAPI;
        this.isReading = false;
        this.progressModal = null;
        this.codeplugData = null;
    }

    /**
     * Connect to radio with automatic port detection
     */
    async connectRadio() {
        try {
            if (window.sessionLogger) {
                sessionLogger.info('Starting professional radio connection via backend');
            }

            // Show connection modal
            this.showConnectionModal();

            // Get available ports
            this.updateConnectionModal('Scanning for AnyTone radios...', 20);
            const portsData = await this.api.getRadioPorts();

            if (!portsData.ports || portsData.ports.length === 0) {
                throw new Error('No compatible radio ports found. Please check:\n• Radio is powered on\n• USB cable is connected\n• Radio drivers are installed');
            }

            // Try each port
            let connected = false;
            for (let i = 0; i < portsData.ports.length && !connected; i++) {
                const port = portsData.ports[i];

                this.updateConnectionModal(`Testing port ${port.port}...`, 40 + (i / portsData.ports.length) * 40);

                try {
                    await this.api.connectRadio(port.port, 9600);
                    connected = true;

                    this.updateConnectionModal(`✅ Connected to AT-D878UV on ${port.port}`, 100);

                    if (window.sessionLogger) {
                        sessionLogger.info('Radio connected successfully', { port: port.port });
                    }

                    // Update UI
                    if (window.radioSerial && window.radioSerial.updateConnectionStatus) {
                        window.radioSerial.updateConnectionStatus(true);
                    }

                } catch (portError) {
                    console.log(`Port ${port.port} failed: ${portError.message}`);
                }
            }

            if (!connected) {
                throw new Error('Could not connect to any AnyTone radio.\n\nTroubleshooting:\n• Ensure radio is in normal mode (not programming mode)\n• Try a different USB port\n• Check cable connection');
            }

            // Keep modal visible briefly
            setTimeout(() => {
                this.hideConnectionModal();
            }, 2000);

            return true;

        } catch (error) {
            this.updateConnectionModal(`❌ Connection failed: ${error.message}`, 0);
            setTimeout(() => {
                this.hideConnectionModal();
            }, 5000);

            if (window.sessionLogger) {
                sessionLogger.error('Radio connection failed', { error: error.message });
            }

            throw error;
        }
    }

    /**
     * Disconnect from radio
     */
    async disconnectRadio() {
        try {
            await this.api.disconnectRadio();

            if (window.radioSerial && window.radioSerial.updateConnectionStatus) {
                window.radioSerial.updateConnectionStatus(false);
            }

            if (window.sessionLogger) {
                sessionLogger.info('Radio disconnected via backend');
            }

            return true;
        } catch (error) {
            if (window.sessionLogger) {
                sessionLogger.error('Radio disconnect failed', { error: error.message });
            }
            throw error;
        }
    }

    /**
     * Read complete codeplug using professional backend
     */
    async readFromRadio() {
        if (this.isReading) {
            alert('⚠️ Radio read already in progress.\n\nPlease wait for the current operation to complete.');
            return;
        }

        try {
            this.isReading = true;
            this.showProgressModal();

            if (window.sessionLogger) {
                sessionLogger.info('Starting professional codeplug read');
            }

            // Check connection
            const status = await this.api.getRadioStatus();
            if (!status.connected) {
                throw new Error('Radio not connected. Please connect your radio first.');
            }

            this.updateProgressModal('Initializing professional radio communication...', 10, 0);

            // Read complete codeplug using Python backend
            const result = await this.api.readCodeplug((message, progress) => {
                this.updateProgressModal(message, progress);
            });

            if (result.success) {
                this.codeplugData = result.codeplug;

                const channelCount = result.codeplug.channels?.length || 0;
                const contactCount = result.codeplug.contacts?.length || 0;

                this.updateProgressModal(
                    `✅ Professional codeplug read complete!\n${channelCount} channels, ${contactCount} contacts loaded.`,
                    100,
                    channelCount
                );

                // Update all views with new data
                this.updateAllViews();

                // Show completion
                this.showCloseButton();

                if (window.sessionLogger) {
                    sessionLogger.info('Professional codeplug read completed', {
                        channels: channelCount,
                        contacts: contactCount,
                        filename: result.filename
                    });
                }

            } else {
                throw new Error('Codeplug read was unsuccessful');
            }

        } catch (error) {
            this.updateProgressModal(`❌ Professional read failed: ${error.message}`, 0);
            this.showCloseButton();

            if (window.sessionLogger) {
                sessionLogger.error('Professional codeplug read failed', { error: error.message });
            }
        } finally {
            this.isReading = false;
        }
    }

    /**
     * Update all views with new codeplug data
     */
    updateAllViews() {
        // Update channels view
        this.updateChannelsView();

        // Future: Update contacts, zones, etc.
    }

    /**
     * Update channels view with JSON data
     */
    updateChannelsView() {
        const mainContent = document.getElementById('main-content');
        const currentView = mainContent.getAttribute('data-current-view');

        console.log(`🎯 Updating views with professional codeplug data - Current view: ${currentView}`);

        if (currentView === 'channel') {
            this.renderChannelsTable();
        }
    }

    /**
     * Render channels table with JSON codeplug data
     */
    renderChannelsTable() {
        console.log('🎯 Rendering channels from professional JSON codeplug');

        const channelTableBody = document.querySelector('#main-content .table tbody');

        if (!channelTableBody) {
            console.warn('🚨 Channel table body not found');
            return;
        }

        const channels = this.api.getChannels();
        console.log(`🎯 Found ${channels.length} channels in professional codeplug`);

        if (channels.length === 0) {
            channelTableBody.innerHTML = `
                <tr>
                    <td colspan="13" class="text-center text-muted">
                        No channel data available. Click "Program > Read From Radio" to load professional codeplug data.
                    </td>
                </tr>
            `;
            return;
        }

        // Clear existing data
        channelTableBody.innerHTML = '';

        // Add professional channel data
        channels.forEach((channel, index) => {
            const row = document.createElement('tr');
            row.innerHTML = `
                <td>${String(channel.number).padStart(3, '0')}</td>
                <td>${this.escapeHtml(channel.name)}</td>
                <td>${channel.rx_frequency}</td>
                <td>${channel.tx_frequency}</td>
                <td>${channel.mode}</td>
                <td>${channel.power}</td>
                <td>${channel.bandwidth}</td>
                <td>${channel.ctcss_rx}</td>
                <td>${channel.ctcss_tx}</td>
                <td>${channel.contact || '-'}</td>
                <td>${channel.radio_id || '-'}</td>
                <td>${channel.optional_signal || '-'}</td>
                <td>
                    <button class="btn btn-xs btn-info" onclick="editChannel(${channel.number})">Edit</button>
                    <button class="btn btn-xs btn-danger m-l-xs" onclick="deleteChannel(${channel.number})">Delete</button>
                </td>
            `;
            channelTableBody.appendChild(row);

            // Log first few channels
            if (index < 5) {
                console.log(`🎯 Professional channel ${channel.number}: ${channel.name} at ${channel.rx_frequency} MHz`);
            }
        });

        console.log(`🎯 Successfully rendered ${channels.length} professional channels`);

        // Update header
        const channelHeader = document.querySelector('#main-content .panel-title');
        if (channelHeader && channelHeader.textContent.includes('Channel')) {
            channelHeader.textContent = `Channel List (${channels.length} channels from professional codeplug)`;
        }
    }

    /**
     * Show connection modal
     */
    showConnectionModal() {
        this.hideConnectionModal(); // Remove any existing

        const modalHTML = `
            <div id="connection-modal" style="
                position: fixed;
                top: 0; left: 0; right: 0; bottom: 0;
                background: rgba(0,0,0,0.8);
                z-index: 99999;
                display: flex;
                align-items: center;
                justify-content: center;
            ">
                <div style="
                    background: white;
                    border-radius: 12px;
                    padding: 40px;
                    max-width: 500px;
                    text-align: center;
                    box-shadow: 0 20px 60px rgba(0,0,0,0.3);
                ">
                    <h4 style="margin: 0 0 20px 0; color: #2c3e50;">
                        <i class="fas fa-broadcast-tower" style="color: #3498db; margin-right: 8px;"></i>
                        Professional Radio Connection
                    </h4>
                    <div style="background: #ecf0f1; height: 8px; border-radius: 4px; margin-bottom: 15px;">
                        <div id="connection-progress-bar" style="
                            background: linear-gradient(90deg, #3498db, #2980b9);
                            height: 100%;
                            width: 0%;
                            border-radius: 4px;
                            transition: width 0.3s ease;
                        "></div>
                    </div>
                    <p id="connection-status" style="margin: 0; color: #34495e; font-size: 14px;">
                        Initializing connection...
                    </p>
                </div>
            </div>
        `;

        document.body.insertAdjacentHTML('beforeend', modalHTML);
    }

    /**
     * Update connection modal
     */
    updateConnectionModal(message, percent) {
        const statusElement = document.getElementById('connection-status');
        const progressBar = document.getElementById('connection-progress-bar');

        if (statusElement) {
            statusElement.textContent = message;
        }

        if (progressBar) {
            progressBar.style.width = `${percent}%`;
        }
    }

    /**
     * Hide connection modal
     */
    hideConnectionModal() {
        const modal = document.getElementById('connection-modal');
        if (modal) {
            modal.remove();
        }
    }

    // Progress modal methods (similar to V1 but for professional operations)
    showProgressModal() {
        this.hideProgressModal(); // Remove existing

        const modalHTML = `
            <div id="radio-progress-modal-v2" style="
                position: fixed;
                top: 0; left: 0; right: 0; bottom: 0;
                background: rgba(0,0,0,0.75);
                z-index: 99999;
            ">
                <div style="
                    position: absolute;
                    top: 50%; left: 50%;
                    transform: translate(-50%, -50%);
                    background: white;
                    border-radius: 12px;
                    box-shadow: 0 20px 60px rgba(0,0,0,0.4);
                    width: 90%;
                    max-width: 550px;
                    min-height: 320px;
                ">
                    <div style="
                        background: linear-gradient(135deg, #27ae60, #2ecc71);
                        color: white;
                        padding: 20px 25px;
                        border-radius: 12px 12px 0 0;
                        text-align: center;
                        position: relative;
                    ">
                        <h4 style="margin: 0; font-weight: 600; font-size: 18px;">
                            <i class="fas fa-cogs" style="margin-right: 8px;"></i>
                            Professional Codeplug Read
                        </h4>
                        <button id="radio-progress-close-v2" style="
                            position: absolute;
                            top: 15px; right: 20px;
                            background: rgba(255,255,255,0.2);
                            border: none; color: white;
                            width: 30px; height: 30px;
                            border-radius: 50%;
                            cursor: pointer;
                            font-size: 16px;
                            display: none;
                            align-items: center;
                            justify-content: center;
                        " onclick="window.radioManagerV2.hideProgressModal()" title="Close">
                            ✕
                        </button>
                    </div>

                    <div style="padding: 35px;">
                        <div style="
                            background: #ecf0f1;
                            border-radius: 12px; height: 14px;
                            margin-bottom: 25px; overflow: hidden;
                            box-shadow: inset 0 2px 4px rgba(0,0,0,0.1);
                        ">
                            <div id="radio-progress-bar-v2" style="
                                background: linear-gradient(90deg, #27ae60, #2ecc71);
                                height: 100%; width: 0%;
                                border-radius: 12px;
                                transition: width 0.4s ease;
                                box-shadow: 0 2px 4px rgba(39,174,96,0.3);
                            "></div>
                        </div>

                        <div style="text-align: center; margin-bottom: 25px;">
                            <h5 id="radio-progress-text-v2" style="
                                color: #2c3e50; margin: 0;
                                font-size: 16px; font-weight: 500;
                                line-height: 1.4;
                            ">
                                Initializing professional radio communication...
                            </h5>
                        </div>

                        <div style="
                            background: linear-gradient(135deg, #f8f9fa, #ffffff);
                            border: 1px solid #e9ecef; border-radius: 8px;
                            padding: 25px; text-align: center;
                            box-shadow: 0 2px 8px rgba(0,0,0,0.05);
                        ">
                            <div style="color: #6c757d; font-size: 11px; font-weight: 600; margin-bottom: 8px;">
                                PROFESSIONAL CODEPLUG PROGRESS
                            </div>
                            <div id="radio-progress-percent-v2" style="
                                color: #27ae60; font-size: 28px;
                                font-weight: 700; line-height: 1;
                            ">0%</div>
                        </div>

                        <div style="text-align: center; margin-top: 25px;">
                            <div style="
                                color: #6c757d; font-size: 13px;
                                background: #f1f3f4; padding: 12px 20px;
                                border-radius: 20px; display: inline-block;
                            ">
                                <i class="fas fa-rocket" style="margin-right: 6px; color: #27ae60;"></i>
                                Using anytone-flash-tools protocol via Python backend
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;

        document.body.insertAdjacentHTML('beforeend', modalHTML);
        this.progressModal = document.getElementById('radio-progress-modal-v2');
    }

    updateProgressModal(message, percent, channelsFound = null) {
        const progressBar = document.getElementById('radio-progress-bar-v2');
        const progressText = document.getElementById('radio-progress-text-v2');
        const progressPercent = document.getElementById('radio-progress-percent-v2');

        if (progressBar) {
            progressBar.style.width = `${Math.round(percent)}%`;
        }

        if (progressText) {
            progressText.textContent = message;
        }

        if (progressPercent) {
            progressPercent.textContent = `${Math.round(percent)}%`;
        }
    }

    showCloseButton() {
        const closeButton = document.getElementById('radio-progress-close-v2');
        if (closeButton) {
            closeButton.style.display = 'flex';
        }
    }

    hideProgressModal() {
        const modal = document.getElementById('radio-progress-modal-v2');
        if (modal) {
            modal.remove();
        }
        this.progressModal = null;
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
}

// Global instance
const radioManagerV2 = new RadioManagerV2();
window.radioManagerV2 = radioManagerV2;

// Auto-load channels when viewing channels page
document.addEventListener('DOMContentLoaded', function() {
    // Override the old loadView function to handle V2 data loading
    const originalLoadView = window.loadView;

    window.loadView = function(viewName) {
        // Call original function
        originalLoadView(viewName);

        // Special handling for channels view with V2 data
        if (viewName === 'channel') {
            setTimeout(() => {
                if (radioManagerV2.api.getCurrentCodeplug()) {
                    console.log('🎯 Loading professional codeplug data into channels view');
                    radioManagerV2.renderChannelsTable();
                }
            }, 200);
        }
    };
});

console.log('🚀 Professional Radio Manager V2 ready - anytone-flash-tools protocol');