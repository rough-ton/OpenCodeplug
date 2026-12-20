/**
 * Radio Serial Communication using Web Serial API
 * Handles direct browser-to-radio communication via Chrome's Serial API
 */

class RadioSerial {
    constructor() {
        this.port = null;
        this.reader = null;
        this.writer = null;
        this.isConnected = false;
        this.isReading = false;

        // Check if Web Serial API is supported
        this.isSupported = 'serial' in navigator;

        // Connection settings for AnyTone radios
        // Note: Some AnyTone models use different baud rates
        this.defaultSettings = {
            baudRate: 9600,  // Try 9600 first (common for many AnyTone models)
            dataBits: 8,
            stopBits: 1,
            parity: 'none',
            bufferSize: 255,
            flowControl: 'none'
        };

        console.log('RadioSerial initialized. Web Serial API supported:', this.isSupported);
    }

    /**
     * Check if Web Serial API is supported
     */
    isWebSerialSupported() {
        return this.isSupported;
    }

    /**
     * Request user to select a serial port and connect
     */
    async requestPort() {
        if (!this.isSupported) {
            throw new Error('Web Serial API not supported in this browser');
        }

        try {
            // Request port from user
            this.port = await navigator.serial.requestPort();
            console.log('Port selected:', this.port);
            return true;
        } catch (error) {
            console.error('Port selection cancelled or failed:', error);
            throw error;
        }
    }

    /**
     * Connect to the selected serial port
     */
    async connect(settings = {}) {
        if (!this.port) {
            throw new Error('No port selected. Call requestPort() first.');
        }

        const connectionSettings = { ...this.defaultSettings, ...settings };

        try {
            await this.port.open(connectionSettings);

            // Get reader and writer for communication
            this.reader = this.port.readable.getReader();
            this.writer = this.port.writable.getWriter();

            this.isConnected = true;

            // Start reading from the port
            this.startReading();

            // Save connection info for auto-reconnect
            this.saveConnectionInfo();

            console.log('Connected to radio on port:', connectionSettings);
            this.updateConnectionStatus(true);

            return true;
        } catch (error) {
            console.error('Failed to connect to radio:', error);
            /* free the port so a retry does not fail with "already open" */
            try {
                if (this.reader) { this.reader.releaseLock(); }
                if (this.writer) { this.writer.releaseLock(); }
                await this.port.close();
            } catch (closeError) { /* the port may never have opened */ }
            this.reader = null;
            this.writer = null;
            this.isConnected = false;
            this.updateConnectionStatus(false);
            throw error;
        }
    }

    /**
     * Disconnect from the serial port
     */
    async disconnect() {
        if (!this.isConnected) {
            alert('ℹ️ Radio is already disconnected.');
            return true;
        }

        try {
            // Show disconnecting state
            const radioText = document.getElementById('radio-status-text');
            radioText.textContent = 'Disconnecting...';

            console.log('Disconnecting from radio...');
            this.isReading = false;

            if (this.reader) {
                await this.reader.cancel();
                this.reader.releaseLock();
                this.reader = null;
            }

            if (this.writer) {
                await this.writer.close();
                this.writer = null;
            }

            if (this.port) {
                await this.port.close();
            }

            this.isConnected = false;
            this.port = null;

            // Clear stored connection info on manual disconnect
            this.clearStoredConnectionInfo();

            console.log('Successfully disconnected from radio');
            this.updateConnectionStatus(false);

            // Log to session logger
            if (window.sessionLogger) {
                sessionLogger.radioDisconnected('user_requested');
            }

            // Success notification
            setTimeout(() => {
                alert('✅ Radio disconnected successfully.');
            }, 100);

            return true;
        } catch (error) {
            console.error('Error during disconnect:', error);

            // Force disconnect state even if error occurred
            this.isConnected = false;
            this.port = null;
            this.updateConnectionStatus(false);

            alert(`⚠️ Disconnect completed with warning:\n\n${error.message}`);
            return true;
        }
    }

    /**
     * Send command to radio
     */
    async sendCommand(command) {
        if (!this.isConnected || !this.writer) {
            throw new Error('Radio not connected');
        }

        try {
            const data = new TextEncoder().encode(command);
            await this.writer.write(data);
            console.log('Sent command:', command);

            // Log to session logger
            if (window.sessionLogger) {
                sessionLogger.radioCommand(command);
            }

            return true;
        } catch (error) {
            console.error('Failed to send command:', error);

            // Log error to session logger
            if (window.sessionLogger) {
                sessionLogger.radioError(error, 'send_command');
            }

            throw error;
        }
    }

    /**
     * Send raw bytes to radio
     */
    async sendBytes(bytes) {
        if (!this.isConnected || !this.writer) {
            throw new Error('Radio not connected');
        }

        try {
            await this.writer.write(bytes);
            console.log('Sent bytes:', bytes);
            return true;
        } catch (error) {
            console.error('Failed to send bytes:', error);
            throw error;
        }
    }

    /**
     * Start reading from the serial port
     */
    async startReading() {
        if (!this.reader || this.isReading) return;

        this.isReading = true;

        try {
            while (this.isReading && this.reader) {
                const { value, done } = await this.reader.read();

                if (done) {
                    console.log('Reader done');
                    break;
                }

                if (value) {
                    this.handleReceivedData(value);
                }
            }
        } catch (error) {
            console.error('Error reading from radio:', error);
        } finally {
            this.isReading = false;
        }
    }

    /**
     * Handle received data from radio
     */
    handleReceivedData(data) {
        // Log raw bytes received
        const hexData = Array.from(data).map(b => '0x' + b.toString(16).padStart(2, '0')).join(' ');
        console.log('📡 Received from radio:', hexData, data);

        // Log to session logger
        if (window.sessionLogger) {
            sessionLogger.info(`Received data: ${hexData} (${data.length} bytes)`);
        }

        // Convert Uint8Array to string for compatibility
        const text = new TextDecoder().decode(data);

        // Dispatch custom event for received data
        window.dispatchEvent(new CustomEvent('radioDataReceived', {
            detail: { data: data, text: text }
        }));
    }

    /**
     * Get available serial ports (only works if user has previously granted access)
     */
    async getAvailablePorts() {
        if (!this.isSupported) {
            return [];
        }

        try {
            const ports = await navigator.serial.getPorts();
            return ports;
        } catch (error) {
            console.error('Failed to get available ports:', error);
            return [];
        }
    }

    /**
     * Get connection status
     */
    getStatus() {
        return {
            isConnected: this.isConnected,
            isSupported: this.isSupported,
            port: this.port ? this.port.getInfo() : null
        };
    }

    /**
     * Save connection info to localStorage for auto-reconnect
     */
    saveConnectionInfo() {
        if (this.port) {
            const portInfo = this.port.getInfo();
            const connectionData = {
                vendorId: portInfo.usbVendorId,
                productId: portInfo.usbProductId,
                timestamp: Date.now(),
                settings: this.defaultSettings
            };
            localStorage.setItem('opencodeplug-radio-connection', JSON.stringify(connectionData));

            if (window.sessionLogger) {
                sessionLogger.info('Radio connection info saved for auto-reconnect', connectionData);
            }
        }
    }

    /**
     * Load connection info from localStorage
     */
    getStoredConnectionInfo() {
        try {
            const stored = localStorage.getItem('opencodeplug-radio-connection');
            return stored ? JSON.parse(stored) : null;
        } catch (error) {
            console.warn('Failed to load stored connection info:', error);
            return null;
        }
    }

    /**
     * Clear stored connection info
     */
    clearStoredConnectionInfo() {
        localStorage.removeItem('opencodeplug-radio-connection');
        if (window.sessionLogger) {
            sessionLogger.info('Stored radio connection info cleared');
        }
    }

    /**
     * Attempt to auto-reconnect to previously used radio
     */
    async attemptAutoReconnect() {
        if (this.isConnected) return true; /* the user connected first, keep that port */
        if (!this.isSupported) {
            return false;
        }

        const storedInfo = this.getStoredConnectionInfo();
        if (!storedInfo) {
            if (window.sessionLogger) {
                sessionLogger.info('No stored radio connection info found');
            }
            return false;
        }

        // Check if stored connection is recent (within last 24 hours)
        const hoursSinceConnection = (Date.now() - storedInfo.timestamp) / (1000 * 60 * 60);
        if (hoursSinceConnection > 24) {
            if (window.sessionLogger) {
                sessionLogger.info('Stored radio connection too old, clearing', {
                    hoursAgo: Math.round(hoursSinceConnection)
                });
            }
            this.clearStoredConnectionInfo();
            return false;
        }

        try {
            // Get previously granted ports
            const availablePorts = await this.getAvailablePorts();

            if (availablePorts.length === 0) {
                if (window.sessionLogger) {
                    sessionLogger.info('No previously granted ports available for auto-reconnect');
                }
                return false;
            }

            // Find matching port by vendor/product ID
            const matchingPort = availablePorts.find(port => {
                const info = port.getInfo();
                return info.usbVendorId === storedInfo.vendorId &&
                       info.usbProductId === storedInfo.productId;
            });

            if (matchingPort) {
                if (window.sessionLogger) {
                    sessionLogger.info('Found matching radio port, attempting auto-reconnect', {
                        vendorId: storedInfo.vendorId,
                        productId: storedInfo.productId
                    });
                }

                // Set the port and connect
                this.port = matchingPort;
                await this.connect(storedInfo.settings || this.defaultSettings);

                if (window.sessionLogger) {
                    sessionLogger.info('Auto-reconnect successful');
                }
                return true;

            } else {
                if (window.sessionLogger) {
                    sessionLogger.info('Previously used radio port not found', {
                        searching: { vendorId: storedInfo.vendorId, productId: storedInfo.productId },
                        available: availablePorts.map(p => p.getInfo())
                    });
                }
                return false;
            }

        } catch (error) {
            if (window.sessionLogger) {
                sessionLogger.warn('Auto-reconnect failed', { error: error.message });
            }
            console.warn('Auto-reconnect attempt failed:', error);
            return false;
        }
    }

    /**
     * Update connection status in UI
     */
    updateConnectionStatus(connected) {
        // Update the Radio Connected button in the navbar
        const radioText = document.getElementById('radio-status-text');
        const radioIndicator = document.getElementById('radio-status-indicator');

        // Only update if elements exist (they may not exist on debug/test pages)
        if (radioText && radioIndicator) {
            if (connected) {
                radioText.textContent = 'Radio Connected';
                radioText.className = 'hidden-sm hidden-md text-success';
                radioIndicator.className = 'on md b-white bottom bg-success';
            } else {
                radioText.textContent = 'Radio Disconnected';
                radioText.className = 'hidden-sm hidden-md text-danger';
                radioIndicator.className = 'on md b-white bottom bg-danger';
            }

            // Update dropdown menu
            this.updateDropdownMenu(connected);
        }
    }

    /**
     * Update the dropdown menu based on connection status
     */
    updateDropdownMenu(connected) {
        const dropdownMenu = document.getElementById('radio-dropdown-menu');

        // Only update if dropdown element exists
        if (!dropdownMenu) return;

        if (connected) {
            dropdownMenu.innerHTML = `
                <li>
                    <span class="arrow top hidden-folded arrow-info"></span>
                    <div class="dropdown-header text-center">
                        <strong>Radio Status: Connected</strong>
                    </div>
                </li>
                <li>
                    <a href="#" onclick="radioSerial.disconnect(); return false;">
                        <i class="fas fa-plug fa-fw text-danger"></i>
                        Disconnect Radio
                    </a>
                </li>
                <li class="divider"></li>
                <li>
                    <a href="#" onclick="showPortInfoModal(); return false;">
                        <i class="fas fa-info-circle fa-fw text-info"></i>
                        Port Information
                    </a>
                </li>
                <li>
                    <a href="#" onclick="showTestConnectionModal(); return false;">
                        <i class="fas fa-broadcast-tower fa-fw text-primary"></i>
                        Test Connection
                    </a>
                </li>
                <li>
                    <a href="#" onclick="showBaudRateTestModal(); return false;">
                        <i class="fas fa-tachometer-alt fa-fw text-warning"></i>
                        Test Baud Rates
                    </a>
                </li>
            `;
        } else {
            dropdownMenu.innerHTML = `
                <li>
                    <span class="arrow top hidden-folded arrow-danger"></span>
                    <div class="dropdown-header text-center">
                        <strong>Radio Disconnected</strong>
                    </div>
                </li>
                <li>
                    <a href="#" onclick="radioSerial.connectRadio(); return false;">
                        <i class="fas fa-plug fa-fw text-success"></i>
                        Connect Radio
                    </a>
                </li>
                <li class="divider"></li>
                <li>
                    <a href="#" onclick="showBrowserSupportModal(); return false;">
                        <i class="fas fa-question-circle fa-fw text-info"></i>
                        Check Browser Support
                    </a>
                </li>
                <li>
                    <a href="#" onclick="showConnectionHelpModal(); return false;">
                        <i class="fas fa-life-ring fa-fw text-warning"></i>
                        Connection Help
                    </a>
                </li>
                <li class="divider"></li>
                <li>
                    <a href="#" onclick="showBaudRateTestModal(); return false;">
                        <i class="fas fa-tachometer-alt fa-fw text-info"></i>
                        Debug: Test Baud Rates
                    </a>
                </li>
            `;
        }
    }

    /**
     * Connect radio (called from UI)
     */
    async connectRadio() {
        try {
            if (!this.isSupported) {
                this.checkSupport();
                return;
            }

            // Show loading state
            const radioText = document.getElementById('radio-status-text');
            const originalText = radioText.textContent;
            radioText.textContent = 'Connecting...';

            console.log('Requesting serial port...');
            await this.requestPort();

            console.log('Connecting to radio...');
            await this.connect();

            console.log('✅ Radio connected successfully!');

            // Log to session logger
            if (window.sessionLogger) {
                sessionLogger.radioConnected(this.port ? this.port.getInfo() : null);
            }

        } catch (error) {
            console.error('Connection failed:', error);

            // Log error to session logger
            if (window.sessionLogger) {
                sessionLogger.radioError(error, 'connection_attempt');
            }

            // Reset status on error
            this.updateConnectionStatus(false);

            // Handle specific error types
            if (error.name === 'NotFoundError') {
                alert('❌ Connection cancelled.\n\nNo serial port was selected.');
            } else if (error.name === 'SecurityError') {
                alert('❌ Security error.\n\nPlease ensure the page is loaded over HTTPS or localhost.');
            } else if (error.name === 'NetworkError') {
                alert('❌ Port access error.\n\nThe selected port may be in use by another application.\n\nPlease close any other radio programming software and try again.');
            } else {
                alert(`❌ Connection failed:\n\n${error.message}\n\nPlease check your radio connection and try again.`);
            }
        }
    }

    /**
     * Show port information
     */
    showPortInfo() {
        if (this.port) {
            const info = this.port.getInfo();
            alert(`Port Information:\nVendor ID: ${info.usbVendorId || 'N/A'}\nProduct ID: ${info.usbProductId || 'N/A'}`);
        }
    }

    /**
     * Check browser support
     */
    checkSupport() {
        if (this.isSupported) {
            alert('✅ Web Serial API is supported in this browser!\n\nYou can connect to your radio directly through the browser.');
        } else {
            alert('❌ Web Serial API is not supported in this browser.\n\nPlease use Chrome 89+ or Edge 89+ for serial communication.');
        }
    }

    /**
     * Test radio connection with multiple methods
     */
    async testConnection() {
        if (!this.isConnected) {
            alert('❌ Radio not connected.\n\nPlease connect your radio first.');
            return;
        }

        if (window.sessionLogger) {
            sessionLogger.info('Starting radio connection test');
        }

        try {
            // Test 1: Send ACK byte
            console.log('🧪 Test 1: Sending ACK (0x06)');
            await this.sendBytes(new Uint8Array([0x06]));
            await this.delay(500);

            // Test 2: Send "PROG" handshake
            console.log('🧪 Test 2: Sending PROG handshake');
            await this.sendBytes(new Uint8Array([0x50, 0x52, 0x4F, 0x47])); // "PROG"
            await this.delay(500);

            // Test 3: Send simple string
            console.log('🧪 Test 3: Sending test string');
            await this.sendCommand('AT'); // Common modem test
            await this.delay(500);

            alert('✅ Radio connection tests completed!\n\nCheck the browser console (F12) and Help > Log for detailed results.\n\nIf no data was received, try:\n• Different baud rate\n• Ensure radio is in programming mode\n• Check cable connection');

            if (window.sessionLogger) {
                sessionLogger.info('Radio connection test completed');
            }

        } catch (error) {
            alert(`❌ Radio connection test failed:\n\n${error.message}`);
            if (window.sessionLogger) {
                sessionLogger.error('Radio connection test failed', { error: error.message });
            }
        }
    }

    /**
     * Delay helper
     */
    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    /**
     * Try different baud rates to find the correct one
     */
    async tryBaudRates() {
        if (!this.port) {
            alert('❌ No radio selected.\n\nPlease connect your radio first.');
            return;
        }

        const baudRates = [9600, 19200, 38400, 57600, 115200];
        let successRate = null;

        if (window.sessionLogger) {
            sessionLogger.info('Starting baud rate detection', { rates: baudRates });
        }

        for (const rate of baudRates) {
            try {
                console.log(`🧪 Testing baud rate: ${rate}`);

                // Disconnect if connected
                if (this.isConnected) {
                    await this.disconnect();
                }

                // Try connecting with this baud rate
                const settings = { ...this.defaultSettings, baudRate: rate };
                await this.connect(settings);

                // Send test command
                console.log(`Sending PROG at ${rate} baud...`);
                await this.sendBytes(new Uint8Array([0x50, 0x52, 0x4F, 0x47])); // "PROG"

                // Wait briefly for response
                await this.delay(1000);

                if (window.sessionLogger) {
                    sessionLogger.info(`Tested baud rate ${rate} - connection established`);
                }

                // Note: We can't automatically detect success without response,
                // but at least we can verify connection works
                successRate = rate;

            } catch (error) {
                console.log(`❌ Baud rate ${rate} failed:`, error.message);
                if (window.sessionLogger) {
                    sessionLogger.warn(`Baud rate ${rate} failed`, { error: error.message });
                }
            }
        }

        if (successRate) {
            alert(`🔍 Baud Rate Test Complete!\n\nLast successful rate: ${successRate}\n\nCheck the browser console (F12) and Help > Log for detailed results.\n\nIf a rate worked, manually set it and try programming again.`);
        } else {
            alert(`❌ No baud rates worked.\n\nCheck:\n• Radio is powered on\n• USB cable is connected\n• Radio is in programming mode\n• No other software is using the radio`);
        }
    }

    /**
     * Show connection help
     */
    showHelp() {
        const helpText = `🔧 Radio Connection Help

To connect your AnyTone radio:

1. 📱 Connect radio via USB cable
2. 🔛 Power on the radio
3. 💻 Click "Connect Radio" button
4. 🔌 Select your radio's port from the browser dialog
5. ✅ Status will show "Radio Connected"

🔄 Auto-Reconnection:
• The system remembers your radio and automatically reconnects when you refresh the page
• Auto-reconnect works for up to 24 hours after last connection
• Previously granted port permissions are preserved by the browser

🔍 Troubleshooting:
• Ensure radio is powered on
• Try different USB ports
• Check cable connection
• Make sure no other software is using the radio
• Use Chrome 89+ or Edge 89+

📋 Compatible Radios:
• AT-D878UV / AT-D878UVII
• AT-D578UV
• AT-D868UV
• Other AnyTone models with USB programming

❓ Still having issues?
Check that your radio is in programming mode and drivers are installed.`;

        alert(helpText);
    }
}

// Create global instance
const radioSerial = new RadioSerial();

// Make available globally
window.radioSerial = radioSerial;

// Initialize dropdown menu when page loads
document.addEventListener('DOMContentLoaded', function() {
    console.log('🔧 OpenCodeplug Radio Serial System initialized');
    console.log('📊 Web Serial API supported:', radioSerial.isSupported);

    // Log initialization
    if (window.sessionLogger) {
        sessionLogger.info('Radio Serial System Initialized', {
            webSerialSupported: radioSerial.isSupported,
            browser: navigator.userAgent,
            features: {
                serial: 'serial' in navigator,
                https: location.protocol === 'https:'
            }
        });

        if (!radioSerial.isSupported) {
            sessionLogger.warn('Web Serial API not supported in this browser', {
                browser: navigator.userAgent,
                recommendation: 'Use Chrome 89+ or Edge 89+ for radio connectivity'
            });
        }
    }

    // Attempt auto-reconnection to previously used radio
    setTimeout(async () => {
        const autoConnected = await radioSerial.attemptAutoReconnect();

        if (!autoConnected && !radioSerial.isConnected) {
            // No auto-reconnect, set to disconnected state
            radioSerial.updateConnectionStatus(false);
        }
    }, 1000); // Small delay to ensure other systems are ready
});

// Listen for radio data events
window.addEventListener('radioDataReceived', function(event) {
    console.log('📡 Radio data received:', event.detail);
    // Handle received radio data here
    // You can add custom processing for different radio responses
});

// Cleanup on page unload
// disconnect() is async and cannot finish during unload, so do not start it.
// The browser releases the serial port when the page goes away.
window.addEventListener('beforeunload', function() {
    radioSerial.isReading = false;
});

// Debug function for developers
window.radioDebug = {
    getStatus: () => radioSerial.getStatus(),
    sendRaw: (data) => radioSerial.sendCommand(data),
    sendBytes: (bytes) => radioSerial.sendBytes(new Uint8Array(bytes)),
    isConnected: () => radioSerial.isConnected,
    port: () => radioSerial.port
};

console.log('🔌 Radio Debug functions available via window.radioDebug');