# OpenCodeplug Backend

Radio communication backend for the OpenCodeplug (AnyTone Customer Programming Software).

## Setup Options

You have two options for radio serial communication:

### Option 1: Web Serial API (Recommended - Simpler)

The frontend uses Chrome's Web Serial API directly in the browser. No backend server needed.

**Requirements:**
- Chrome 89+ or Edge 89+
- HTTPS or localhost (required for Web Serial API)

**Usage:**
1. Open the OpenCodeplug frontend in Chrome
2. Click "Radio Disconnected" in the top right
3. Click "Connect Radio"
4. Select your radio's serial port from the browser dialog
5. Radio will connect automatically

### Option 2: Python Backend Server (Advanced)

For more advanced serial communication or if you need server-side processing.

**Setup:**
```bash
# Install Python dependencies
pip install -r requirements.txt

# Start the server
python radio_server.py
```

**Server runs on:** `http://localhost:5001`

**Host binding:** servers listen on `127.0.0.1` by default. Set `FLASK_HOST=0.0.0.0` to allow LAN access. This exposes the unauthenticated radio API to your network, so only do it on a trusted network.

**Note:** `radio_server.py` (API only) and `anytone_server.py` (API plus web interface) are alternative backends. Both use port 5001, so run only one at a time. Use `anytone_server.py` for the full web interface.

**API Endpoints:**
- `GET /api/radio/ports` - Get available serial ports
- `POST /api/radio/connect` - Connect to radio
- `POST /api/radio/disconnect` - Disconnect from radio
- `GET /api/radio/status` - Get connection status
- `POST /api/radio/send` - Send command to radio

## Radio Connection Features

### Frontend Features:
- ✅ Real-time connection status display
- ✅ Dynamic dropdown menu (Connect/Disconnect options)
- ✅ Browser serial port selection
- ✅ Connection status indicators
- ✅ Error handling and user feedback

### Backend Features (Python option):
- ✅ Serial port discovery
- ✅ Radio connection management
- ✅ Command sending/receiving
- ✅ RESTful API for frontend integration
- ✅ CORS support for web interface

## Supported Radios

This system is designed to work with AnyTone radios that support serial programming:
- AT-D878UV
- AT-D578UV
- AT-D868UV
- And other compatible AnyTone models

## Browser Compatibility

**Web Serial API Support:**
- ✅ Chrome 89+
- ✅ Edge 89+
- ❌ Firefox (not supported)
- ❌ Safari (not supported)

For unsupported browsers, use the Python backend option.

## Usage

1. **Connect your radio** via USB cable
2. **Open OpenCodeplug** in Chrome browser
3. **Click "Radio Disconnected"** in the top-right corner
4. **Select "Connect Radio"** from the dropdown
5. **Choose your radio's port** in the browser dialog
6. **Status updates** to "Radio Connected" when successful

## Troubleshooting

### Connection Issues:
- Ensure radio is powered on and in programming mode
- Check USB cable connection
- Try different USB ports
- Verify radio drivers are installed
- Use Device Manager (Windows) to check COM port assignment

### Browser Issues:
- Use Chrome 89+ or Edge 89+
- Ensure page is loaded via HTTPS or localhost
- Check browser console for error messages
- Clear browser cache if issues persist

### Python Backend Issues:
- Check `pip install -r requirements.txt` completed successfully
- Verify radio port permissions (Linux/Mac: may need `sudo` or user groups)
- Check firewall settings for port 5001
- Review server console output for error messages