# 🚀 AnyTone CPS Professional V2

**Professional radio programming software with anytone-flash-tools protocol**

## 🏗️ Architecture Revolution

We've completely redesigned the system to use **professional radio programming architecture**:

### **V1 (Legacy): JavaScript-Only Approach**
- ❌ **Incomplete protocol** implementation in JavaScript
- ❌ **Fragmented communication** (500+ individual serial requests)
- ❌ **Limited reliability** due to browser constraints
- ❌ **Mixed concerns** (radio I/O + UI in same code)

### **V2 (Professional): Python Backend + JSON Frontend**
- ✅ **Proven anytone-flash-tools protocol** in Python
- ✅ **Complete memory dump** → **structured JSON** → **web interface**
- ✅ **Professional reliability** with proper error handling
- ✅ **Clean separation**: Radio I/O ↔ Data Processing ↔ Web UI
- ✅ **Future-ready** for writing codeplugs back to radio

## 🎯 System Components

### **Backend: Python Server** (`backend/anytone_server.py`)
- **Real anytone-flash-tools protocol** implementation
- **Complete codeplug reading** (channels, contacts, zones, settings)
- **JSON export/import** for web interface
- **REST API** for frontend communication
- **Professional error handling** and logging

### **Frontend: JSON-Based Web Interface**
- **Web Serial client** (`js/anytone-client-pure.js`) reads the radio directly in the browser
- **Clean JSON data** processing (no binary parsing in JavaScript)
- **Modern progress modals** with professional styling

## 🚀 Quick Start

### **1. Start the Professional System**
```bash
# Method 1: Use the startup script
./start_anytone_cps.sh

# Method 2: Manual startup
pip3 install -r requirements.txt
cd backend
python3 anytone_server.py
```

### **2. Open Web Interface**
- **Professional Interface**: http://localhost:5001
- **Legacy Interface**: http://localhost:8001/frontend/ (if needed)

> `backend/anytone_server.py` and `backend/radio_server.py` are alternative backends that both use port 5001. Run only one at a time; `anytone_server.py` is the one that serves the web interface.

### **3. Connect and Read Your Radio**
1. **Power on your AT-D878UV**
2. **Connect USB cable**
3. **Click "📡 Professional Radio Read"** in the Program menu
4. **Watch the professional progress modal**
5. **View your complete codeplug** in structured JSON format
6. **Click "Disconnect Radio"** when you are done

A read leaves the radio in PC Mode, so its screen stays on the programming display. The radio only restarts after a write or after Disconnect Radio. Writing to the radio is not built yet: the Write button is disabled and labelled "coming soon" (see issue #39).

## 📋 Features

### **Professional Radio Reading**
- ✅ **Complete codeplug dump** (256KB+ memory regions)
- ✅ **Structured channel data** with proper frequency parsing
- ✅ **Contact lists** (up to 10,000 digital contacts)
- ✅ **Zone configurations** and scan lists
- ✅ **Radio settings** and general configuration
- ✅ **Automatic file saving** with timestamps
- ✅ **Faster read**: the contact ID table is read in one pass and decoded correctly
- ✅ **Data audit against qdmr and a D878UVII**: channel, address book, FM, 2-Tone, general settings, APRS and hot key records are decoded at qdmr's byte offsets. Friends are not read yet, and some sections were only checked against empty data (see issue #40)

### **Professional Web Interface**
- ✅ **Real-time progress** with professional modals
- ✅ **Automatic port detection** for AnyTone radios
- ✅ **JSON data management** (load/save codeplugs)
- ✅ **Session logging** for troubleshooting
- ✅ **Clean channel tables** with all radio data

### **Future Capabilities**
- 🔄 **Professional codeplug editing** (channels, contacts, zones)
- 🔄 **Write back to radio** (JSON → binary conversion)
- 🔄 **Multiple radio model support** (AT-D578UV, AT-D868UV, etc.)
- 🔄 **Codeplug comparison** and merging tools

## 🔧 Technical Details

### **Memory Map (AT-D878UV)**
```
Channels:  0x000000 - 0x040000 (256KB) - 4000 channels × 64 bytes
Contacts:  0x140000 - 0x1A0000 (384KB) - 10000 contacts × 36 bytes
Zones:     0x0F6000 - 0x0FA000 (16KB)  - Zone definitions
Settings:  0x022000 - 0x023000 (4KB)   - General configuration
```

### **API Endpoints**
```
GET  /api/radio/ports       - List available radio ports
POST /api/radio/connect     - Connect to specific port
POST /api/radio/disconnect  - Disconnect from radio
GET  /api/radio/status      - Get connection status
POST /api/radio/read        - Read complete codeplug
GET  /api/codeplugs         - List saved codeplug files
GET  /api/codeplugs/:file   - Load specific codeplug
```

### **JSON Codeplug Format**
```json
{
  "metadata": {
    "radio_model": "AT-D878UV",
    "firmware_version": "V1.01",
    "read_timestamp": "2026-03-25T22:15:30",
    "total_size": 665600
  },
  "channels": [
    {
      "number": 1,
      "name": "Local Repeater",
      "rx_frequency": "146.52000",
      "tx_frequency": "146.52000",
      "mode": "Analog",
      "power": "High",
      "bandwidth": "25kHz",
      "ctcss_rx": "100.0",
      "ctcss_tx": "100.0"
    }
  ],
  "contacts": [...],
  "zones": [...],
  "settings": {...}
}
```

## 🆚 V1 vs V2 Comparison

| Feature | V1 (Legacy) | V2 (Professional) |
|---------|-------------|-------------------|
| **Protocol** | JavaScript simulation | Real anytone-flash-tools |
| **Communication** | 500+ requests | Single memory dump |
| **Data Format** | Binary in browser | Clean JSON |
| **Reliability** | Browser-limited | Professional backend |
| **Channel Count** | ~100 found | Complete codeplug |
| **Future Writing** | Difficult | JSON → Binary ready |

## 🛠️ Development

### **Backend Development**
```bash
cd backend
python3 anytone_server.py  # Start development server
```

### **Frontend Development**
```bash
cd frontend
python3 -m http.server 8000  # Serve frontend files
```

### **Adding New Radio Models**
1. **Add memory map** to `anytone_server.py`
2. **Implement model-specific parsing**
3. **Update frontend** for model selection
4. **Test with real hardware**

## 📚 References

- **anytone-flash-tools**: https://github.com/reald/anytone-flash-tools
- **AT-D878UV Manual**: Official AnyTone documentation
- **DMR Protocol**: Digital mobile radio specifications
- **Web Serial API**: https://developer.mozilla.org/en-US/docs/Web/API/Web_Serial_API

## 📜 Licence

AT CPS is free software under the GNU General Public License, version 3 or (at your option) any later version. See `LICENSE`. Third-party sources, the licences they carry and how this project uses them are listed in `NOTICE.md`.

## 🎉 Result

**You now have professional-grade radio programming software** that:
- ✅ **Reads complete codeplugs** reliably using proven protocols
- ✅ **Works with structured JSON data** for easy web development
- ✅ **Provides professional user experience** with proper progress tracking
- ✅ **Sets foundation** for complete radio programming suite

**This is the RIGHT way to build radio programming software!** 🚀