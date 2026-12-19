#!/bin/bash
# AnyTone CPS Professional Startup Script
# Starts the Python backend and opens the web interface

echo "🚀 AnyTone CPS Professional - Starting System"
echo "============================================"
echo ""

# Check if Python is available
if ! command -v python3 &> /dev/null; then
    echo "❌ Python 3 not found. Please install Python 3 first."
    exit 1
fi

# Check if pip is available
if ! command -v pip3 &> /dev/null; then
    echo "❌ pip3 not found. Please install pip for Python 3."
    exit 1
fi

echo "✅ Python 3 found: $(python3 --version)"
echo ""

# Install requirements if not already installed
echo "📦 Installing Python dependencies..."
pip3 install -r requirements.txt --quiet

if [ $? -eq 0 ]; then
    echo "✅ Dependencies installed successfully"
else
    echo "❌ Failed to install dependencies"
    exit 1
fi

echo ""
echo "🔧 Starting AnyTone CPS Backend Server..."
echo "   - Radio communication: Professional anytone-flash-tools protocol"
echo "   - Web interface: http://localhost:5001"
echo "   - API endpoints: http://localhost:5001/api/*"
echo ""

# Start the backend server
cd backend
python3 anytone_server.py

echo ""
echo "🛑 AnyTone CPS Backend stopped"