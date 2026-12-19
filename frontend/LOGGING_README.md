# OpenCodeplug Client-Side Logging System

Complete browser-based logging system with **zero server storage** - all data kept locally in the browser.

## 🎯 Features Implemented

### ✅ **Client-Side Storage Only**
- All logs stored in browser `localStorage`
- **No server communication** or data transmission
- **No privacy concerns** - data never leaves your browser
- Automatic cleanup of old logs (30+ days)

### ✅ **Session Management**
- Each browser session gets unique ID
- Track logs across page reloads and browser restarts
- Session-specific and historical log filtering

### ✅ **Log Levels & Filtering**
- **DEBUG:** Detailed debugging information
- **INFO:** General information (radio connections, navigation)
- **WARN:** Warning conditions
- **ERROR:** Error conditions
- **CRITICAL:** Critical system errors

### ✅ **Radio Integration**
- Automatic logging of radio connection events
- Radio command logging (debug level)
- Error logging with full context
- Port information and connection status

### ✅ **Professional Log Viewer**
- Access via **Help > Log** menu
- Real-time log updates
- Log level filtering
- Auto-scroll functionality
- Export logs as JSON
- Storage usage statistics

## 🚀 **How to Access Logs**

1. **Open OpenCodeplug** in your browser
2. **Connect/disconnect a radio** to generate log entries
3. **Navigate between views** to generate navigation logs
4. **Click Help > Log** to open the log viewer
5. **Filter by log level** (Info & Above recommended)
6. **Export logs** if needed for troubleshooting

## 📊 **What Gets Logged**

### **INFO Level Logs:**
- ✅ **OpenCodeplug session started/ended**
- ✅ **Radio connected/disconnected**
- ✅ **View navigation** (Dashboard, Channel, Zone, etc.)
- ✅ **Interface interactions** (About dialog, etc.)
- ✅ **Browser and system information**

### **WARNING Level Logs:**
- ⚠️ **Browser compatibility issues**
- ⚠️ **Non-critical radio errors**
- ⚠️ **Storage cleanup events**

### **ERROR Level Logs:**
- ❌ **Radio connection failures**
- ❌ **Communication errors**
- ❌ **Port access problems**
- ❌ **System errors with full stack traces**

### **DEBUG Level Logs:**
- 🔍 **Radio commands sent/received**
- 🔍 **Detailed system events**
- 🔍 **Development information**

## 🛠️ **Storage Management**

### **Automatic Features:**
- **Cleanup old logs** (30+ days automatically removed)
- **Storage limit protection** (max 1000 entries)
- **Quota exceeded handling** (fallback cleanup)
- **Session tracking** with unique IDs

### **Manual Controls:**
- **Clear all logs** (Help > Log > Clear button)
- **Export logs** (Help > Log > Export button)
- **Filter by level** (Debug, Info, Warnings, Errors)
- **Storage statistics** (total entries, storage size)

## 📋 **Log Viewer Interface**

### **Controls:**
- **Log Level Filter:** Show only logs at selected level and above
- **Auto-scroll:** Automatically scroll to newest entries
- **Refresh:** Manual refresh (auto-updates every 2 seconds)
- **Export:** Download logs as JSON file
- **Clear:** Delete all stored logs

### **Display Features:**
- **Color-coded log levels** for easy scanning
- **Timestamps** for all entries
- **Session indicators** (current session highlighted)
- **Structured data display** for complex log entries
- **Real-time updates** when new logs are added

## 🔧 **Technical Implementation**

### **Files Added:**
- `js/session-logger.js` - Core logging system
- `js/log-viewer.js` - Modal log viewer interface
- `test-logging.html` - Testing and demonstration page

### **Integration Points:**
- **Radio Serial System:** Automatic connection/error logging
- **Navigation System:** View change logging
- **Help Menu:** Direct access to log viewer
- **Error Handling:** Comprehensive error capture

### **Storage Structure:**
```json
{
  "id": "unique_log_id",
  "sessionId": "session_2024...",
  "timestamp": "2024-01-01T12:00:00.000Z",
  "level": "INFO",
  "message": "Radio Connected",
  "data": {
    "portInfo": {...},
    "event": "radio_connected"
  },
  "url": "http://localhost:8000/"
}
```

## 🎮 **Testing the System**

### **Test Page:** `test-logging.html`
- Generate sample log entries
- View storage information
- Test log viewer functionality
- Export/clear logs

### **Live Testing in OpenCodeplug:**
1. Open OpenCodeplug interface
2. Connect/disconnect radio (generates logs)
3. Navigate between views (generates navigation logs)
4. Open Help > Log to view all activity
5. Try different log level filters

## 🔒 **Privacy & Security**

### **✅ What's Safe:**
- **All data stays local** to your browser
- **No network communication** for logging
- **No server storage** or transmission
- **No tracking or analytics**
- **Full user control** over log data

### **🧹 Maintenance:**
- Old logs automatically cleaned up
- Storage quota protection prevents browser slowdown
- Manual clear function for immediate cleanup
- Export function for backup before clearing

## 🎯 **Usage Recommendations**

### **For Users:**
- Keep log level at **"Info & Above"** for relevant information
- Use **Export** feature before clearing logs if troubleshooting
- **Auto-scroll enabled** shows newest entries first
- Check logs when experiencing radio connection issues

### **For Developers:**
- Use `sessionLogger.debug()` for development information
- Use `sessionLogger.info()` for user-relevant events
- Use `sessionLogger.error()` for all error conditions
- Include relevant context data in log entries

## 🎊 **Ready to Use!**

The OpenCodeplug logging system is now fully operational and integrated with your radio interface. All radio connections, disconnections, errors, and navigation will be automatically logged and available through **Help > Log**.

**No configuration needed** - it works automatically as soon as you start using OpenCodeplug!