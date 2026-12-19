/**
 * OpenCodeplug Radio Reader
 * High-level interface for reading data from AnyTone radios
 * Integrates with the UI and handles data processing
 */

class RadioReader {
    constructor() {
        this.protocol = window.anyToneProtocol;
        this.isReading = false;
        this.channelData = [];
        this.progressModal = null;
    }

    /**
     * Initialize radio reader
     */
    init() {
        // Set up protocol with radio serial connection
        if (window.radioSerial) {
            this.protocol.setRadioSerial(window.radioSerial);
        }

        // Set up progress callback
        this.protocol.setProgressCallback(this.updateProgressModal.bind(this));

        console.log('📡 Radio Reader initialized');
    }

    /**
     * Discover the correct protocol for this radio
     */
    async discoverProtocol() {
        if (!window.radioSerial || !window.radioSerial.isConnected) {
            alert('❌ Radio not connected.\n\nPlease connect your radio first.');
            return;
        }

        try {
            if (window.sessionLogger) {
                sessionLogger.info('Starting protocol discovery');
            }

            await this.protocol.discoverProtocol();

            alert('🔍 Protocol Discovery Complete!\n\nCheck the browser console (F12) and Help > Log for detailed results.\n\nLook for any hex responses from your radio to determine the correct programming sequence.');

        } catch (error) {
            alert(`❌ Protocol discovery failed:\n\n${error.message}`);
            if (window.sessionLogger) {
                sessionLogger.error('Protocol discovery failed', { error: error.message });
            }
        }
    }

    /**
     * Read all data from radio (triggered by "Read From Radio" button)
     */
    async readFromRadio() {
        if (this.isReading) {
            alert('⚠️ Radio read already in progress.\n\nPlease wait for the current operation to complete.');
            return;
        }

        if (!window.radioSerial || !window.radioSerial.isConnected) {
            alert('❌ Radio not connected.\n\nPlease connect your radio first before reading data.');
            return;
        }

        try {
            this.isReading = true;

            // Show progress modal with debug logging
            console.log('🎯 Showing progress modal...');
            this.showProgressModal();

            // Verify modal is created
            setTimeout(() => {
                const modal = document.getElementById('radio-progress-modal');
                console.log('🎯 Progress modal element:', modal ? 'Found' : 'NOT FOUND');
                if (modal) {
                    console.log('🎯 Modal style.display:', modal.style.display);
                    // Force display if needed
                    modal.style.display = 'block';
                    modal.style.zIndex = '9999';
                }
            }, 100);

            if (window.sessionLogger) {
                sessionLogger.info('Radio read operation started');
            }

            // Read channel data
            this.updateProgressModal('Preparing to read radio data...', 0);
            const channels = await this.protocol.readChannels();

            // Process and store channel data
            this.channelData = channels;

            // Update channels view if it's currently displayed
            this.updateChannelsView();

            // Show completion status in progress modal
            const channelCount = channels.length;
            this.updateProgressModal(`✅ Read completed! Found ${channelCount} channels from radio.`, 100, channelCount);

            if (window.sessionLogger) {
                sessionLogger.info(`Radio read completed - ${channelCount} channels processed`);
            }

            // Show close button - user can close manually
            this.showCloseButton();

        } catch (error) {
            // Show error in progress modal instead of hiding it
            this.updateProgressModal(`❌ Error: ${error.message}`, 0, 0);
            this.showCloseButton();

            if (window.sessionLogger) {
                sessionLogger.radioError(error, 'readFromRadio');
            }
        } finally {
            this.isReading = false;
        }
    }

    /**
     * Update the channels view with read data
     */
    updateChannelsView() {
        // Check if channels view is currently displayed
        const mainContent = document.getElementById('main-content');
        const currentView = mainContent.getAttribute('data-current-view');

        console.log(`🎯 Current view: "${currentView}", Channel data count: ${this.channelData.length}`);

        if (currentView === 'channel') {
            console.log('🎯 Rendering channels table (user is on Channels view)');
            this.renderChannelsTable();
        } else {
            console.log('🎯 User is not on Channels view - data stored but not rendered yet');
        }

        if (window.sessionLogger) {
            sessionLogger.info(`Channels view updated with ${this.channelData.length} channels (current view: ${currentView})`);
        }
    }

    /**
     * Render channels table with read data
     */
    renderChannelsTable() {
        console.log(`🎯 Rendering channels table: ${this.channelData.length} channels`);

        const channelTableBody = document.querySelector('#main-content .table tbody');

        if (!channelTableBody) {
            console.warn('🚨 Channel table body not found in current view');
            return;
        }

        console.log('🎯 Channel table body found, clearing existing content');

        if (this.channelData.length === 0) {
            console.log('🎯 No channel data available');
            channelTableBody.innerHTML = `
                <tr>
                    <td colspan="13" class="text-center text-muted">
                        No channel data available. Click "Program > Read From Radio" to load data.
                    </td>
                </tr>
            `;
            return;
        }

        // Clear existing data (including static template data)
        channelTableBody.innerHTML = '';
        console.log('🎯 Cleared existing table content, adding dynamic channel data');

        // Add channel data rows
        this.channelData.forEach((channel, index) => {
            const row = document.createElement('tr');
            row.innerHTML = `
                <td>${String(channel.number).padStart(3, '0')}</td>
                <td>${this.escapeHtml(channel.name)}</td>
                <td>${channel.rxFreq}</td>
                <td>${channel.txFreq}</td>
                <td>${channel.mode}</td>
                <td>${channel.power}</td>
                <td>${channel.bandwidth}</td>
                <td>${channel.ctcssRx}</td>
                <td>${channel.ctcssTx}</td>
                <td>${channel.contact}</td>
                <td>${channel.radioId}</td>
                <td>${channel.optionalSignal}</td>
                <td>
                    <button class="btn btn-xs btn-info" onclick="editChannel(${channel.number})">Edit</button>
                    <button class="btn btn-xs btn-danger m-l-xs" onclick="deleteChannel(${channel.number})">Delete</button>
                </td>
            `;
            channelTableBody.appendChild(row);

            // Log first few channels for debugging
            if (index < 5) {
                console.log(`🎯 Added channel ${channel.number}: ${channel.name} at ${channel.rxFreq} MHz`);
            }
        });

        console.log(`🎯 Successfully added ${this.channelData.length} rows to channel table`);

        // Update channel count in header if present
        const channelHeader = document.querySelector('#main-content .panel-title');
        if (channelHeader && channelHeader.textContent.includes('Channel')) {
            channelHeader.textContent = `Channel List (${this.channelData.length} channels)`;
            console.log('🎯 Updated channel header with count');
        }
    }

    /**
     * Show progress modal
     */
    showProgressModal() {
        // Remove any existing modal first
        const existingModal = document.getElementById('radio-progress-modal');
        if (existingModal) {
            existingModal.remove();
        }

        console.log('🎯 Creating progress modal HTML...');

        const modalHTML = `
            <div id="radio-progress-modal" style="
                position: fixed;
                top: 0;
                left: 0;
                right: 0;
                bottom: 0;
                background: rgba(0,0,0,0.75);
                z-index: 99999;
            ">
                <div style="
                    position: absolute;
                    top: 50%;
                    left: 50%;
                    transform: translate(-50%, -50%);
                    background: white;
                    border-radius: 12px;
                    box-shadow: 0 20px 60px rgba(0,0,0,0.4);
                    width: 90%;
                    max-width: 550px;
                    min-height: 300px;
                ">
                    <!-- Header -->
                    <div style="
                        background: linear-gradient(135deg, #3498db, #2980b9);
                        color: white;
                        padding: 20px 25px;
                        border-radius: 12px 12px 0 0;
                        text-align: center;
                        position: relative;
                    ">
                        <h4 style="margin: 0; font-weight: 600; font-size: 18px;">
                            <i class="fas fa-broadcast-tower" style="margin-right: 8px;"></i>
                            AT-D878UV Radio Read
                        </h4>
                        <!-- Close Button -->
                        <button id="radio-progress-close" style="
                            position: absolute;
                            top: 15px;
                            right: 20px;
                            background: rgba(255,255,255,0.2);
                            border: none;
                            color: white;
                            width: 30px;
                            height: 30px;
                            border-radius: 50%;
                            cursor: pointer;
                            font-size: 16px;
                            display: none;
                            align-items: center;
                            justify-content: center;
                        " onclick="window.radioReader.hideProgressModal()" title="Close">
                            ✕
                        </button>
                    </div>

                    <!-- Body -->
                    <div style="padding: 35px;">
                        <!-- Progress Bar -->
                        <div style="
                            background: #ecf0f1;
                            border-radius: 12px;
                            height: 14px;
                            margin-bottom: 25px;
                            overflow: hidden;
                            box-shadow: inset 0 2px 4px rgba(0,0,0,0.1);
                        ">
                            <div id="radio-progress-bar" style="
                                background: linear-gradient(90deg, #27ae60, #2ecc71);
                                height: 100%;
                                width: 0%;
                                border-radius: 12px;
                                transition: width 0.4s ease;
                                box-shadow: 0 2px 4px rgba(39,174,96,0.3);
                            "></div>
                        </div>

                        <!-- Status Text -->
                        <div style="text-align: center; margin-bottom: 25px;">
                            <h5 id="radio-progress-text" style="
                                color: #2c3e50;
                                margin: 0;
                                font-size: 16px;
                                font-weight: 500;
                                line-height: 1.4;
                            ">
                                Initializing radio communication...
                            </h5>
                        </div>

                        <!-- Progress Stats -->
                        <div style="
                            background: linear-gradient(135deg, #f8f9fa, #ffffff);
                            border: 1px solid #e9ecef;
                            border-radius: 8px;
                            padding: 25px;
                            display: flex;
                            justify-content: space-around;
                            text-align: center;
                            box-shadow: 0 2px 8px rgba(0,0,0,0.05);
                        ">
                            <div>
                                <div style="color: #6c757d; font-size: 11px; font-weight: 600; letter-spacing: 0.5px; margin-bottom: 8px;">PROGRESS</div>
                                <div id="radio-progress-percent" style="
                                    color: #2980b9;
                                    font-size: 28px;
                                    font-weight: 700;
                                    line-height: 1;
                                ">0%</div>
                            </div>
                            <div style="width: 1px; background: #dee2e6; margin: 0 20px;"></div>
                            <div>
                                <div style="color: #6c757d; font-size: 11px; font-weight: 600; letter-spacing: 0.5px; margin-bottom: 8px;">CHANNELS FOUND</div>
                                <div id="radio-channels-found" style="
                                    color: #27ae60;
                                    font-size: 28px;
                                    font-weight: 700;
                                    line-height: 1;
                                ">0</div>
                            </div>
                        </div>

                        <!-- Info -->
                        <div style="text-align: center; margin-top: 25px;">
                            <div style="
                                color: #6c757d;
                                font-size: 13px;
                                background: #f1f3f4;
                                padding: 12px 20px;
                                border-radius: 20px;
                                display: inline-block;
                            ">
                                <i class="fas fa-info-circle" style="margin-right: 6px; color: #3498db;"></i>
                                Reading complete memory from radio, then processing locally
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;

        document.body.insertAdjacentHTML('beforeend', modalHTML);
        this.progressModal = document.getElementById('radio-progress-modal');
        this.channelsFoundCount = 0;

        console.log('🎯 Progress modal created and should be visible');
    }

    /**
     * Update progress modal
     */
    updateProgressModal(message, percent, channelsFound = null) {
        console.log(`🎯 Updating progress: ${message} (${percent}%) - Channels: ${channelsFound}`);

        if (!this.progressModal) {
            console.log('🎯 WARNING: Progress modal not found!');
            return;
        }

        const progressBar = document.getElementById('radio-progress-bar');
        const progressText = document.getElementById('radio-progress-text');
        const progressPercent = document.getElementById('radio-progress-percent');
        const channelsFoundElement = document.getElementById('radio-channels-found');

        if (progressBar) {
            progressBar.style.width = `${Math.round(percent)}%`;
            console.log(`🎯 Progress bar updated to ${percent}%`);

            // Change color and add glow when complete
            if (percent === 100) {
                progressBar.style.background = 'linear-gradient(90deg, #27ae60, #2ecc71)';
                progressBar.style.boxShadow = '0 2px 12px rgba(39,174,96,0.6)';
            }
        }

        if (progressText) {
            progressText.textContent = message;

            // Style completion message
            if (percent === 100) {
                progressText.style.color = '#27ae60';
                progressText.style.fontWeight = '600';
            }
        }

        if (progressPercent) {
            progressPercent.textContent = `${Math.round(percent)}%`;

            // Style completion percentage
            if (percent === 100) {
                progressPercent.style.color = '#27ae60';
            }
        }

        if (channelsFound !== null && channelsFoundElement) {
            this.channelsFoundCount = channelsFound;
            channelsFoundElement.textContent = channelsFound;
        } else if (channelsFoundElement && this.channelsFoundCount !== undefined) {
            channelsFoundElement.textContent = this.channelsFoundCount;
        }
    }

    /**
     * Show close button when operation is complete
     */
    showCloseButton() {
        const closeButton = document.getElementById('radio-progress-close');
        if (closeButton) {
            closeButton.style.display = 'flex';
            closeButton.style.animation = 'fadeIn 0.3s ease';
        }
    }

    /**
     * Hide progress modal
     */
    hideProgressModal() {
        console.log('🎯 Hiding progress modal...');
        const modal = document.getElementById('radio-progress-modal');
        if (modal) {
            modal.style.animation = 'fadeOut 0.3s ease';
            setTimeout(() => {
                modal.remove();
            }, 300);
        }
        this.progressModal = null;
    }

    /**
     * Get channel data
     */
    getChannelData() {
        return this.channelData;
    }

    /**
     * Get channel count
     */
    getChannelCount() {
        return this.channelData.length;
    }

    /**
     * Clear channel data
     */
    clearChannelData() {
        this.channelData = [];
        if (window.sessionLogger) {
            sessionLogger.info('Channel data cleared');
        }
    }

    /**
     * Escape HTML characters
     */
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
}

// Channel management functions (called from UI)
window.editChannel = function(channelNumber) {
    alert(`Edit Channel ${channelNumber}\n\nChannel editing functionality will be implemented in a future update.`);

    if (window.sessionLogger) {
        sessionLogger.info(`Edit channel ${channelNumber} requested`);
    }
};

window.deleteChannel = function(channelNumber) {
    if (confirm(`Delete Channel ${channelNumber}?\n\nThis action cannot be undone.`)) {
        // Remove from channel data
        if (window.radioReader) {
            const channels = window.radioReader.getChannelData();
            const updatedChannels = channels.filter(ch => ch.number !== channelNumber);
            window.radioReader.channelData = updatedChannels;
            window.radioReader.updateChannelsView();
        }

        if (window.sessionLogger) {
            sessionLogger.info(`Channel ${channelNumber} deleted`);
        }
    }
};

// Create global radio reader instance
const radioReader = new RadioReader();

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', function() {
    // Small delay to ensure other systems are ready
    setTimeout(() => {
        radioReader.init();
    }, 1000);
});

// Make available globally
window.radioReader = radioReader;

console.log('📖 OpenCodeplug Radio Reader ready - accessible via window.radioReader');