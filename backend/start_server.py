#!/usr/bin/env python3
"""
Startup script for OpenCodeplug Radio Backend Server
"""

import sys
import subprocess
import os

def check_requirements():
    """Check if required packages are installed"""
    required_packages = ['flask', 'flask-cors', 'pyserial']
    missing_packages = []

    for package in required_packages:
        try:
            __import__(package.replace('-', '_'))
        except ImportError:
            missing_packages.append(package)

    return missing_packages

def install_requirements():
    """Install missing requirements"""
    try:
        subprocess.check_call([sys.executable, '-m', 'pip', 'install', '-r', 'requirements.txt'])
        return True
    except subprocess.CalledProcessError:
        return False

def main():
    print("=== OpenCodeplug Radio Backend Server ===")
    print()

    # Check for requirements
    missing = check_requirements()

    if missing:
        print(f"Missing required packages: {', '.join(missing)}")
        print("Attempting to install requirements...")

        if install_requirements():
            print("Requirements installed successfully!")
        else:
            print("Failed to install requirements. Please run:")
            print("pip install -r requirements.txt")
            return 1

    # Import and start the server
    try:
        from radio_server import app, radio

        print("Starting OpenCodeplug Radio Server...")
        print("Server will be available at: http://localhost:5001")
        print("Binds 127.0.0.1 by default; set FLASK_HOST=0.0.0.0 for LAN access (exposes the unauthenticated radio API)")
        print()
        print("Available serial ports:")
        ports = radio.get_available_ports()
        if ports:
            for i, port in enumerate(ports, 1):
                print(f"  {i}. {port['device']} - {port['description']}")
        else:
            print("  No serial ports found")

        print()
        print("API Endpoints:")
        print("  GET  /api/radio/ports     - List available ports")
        print("  POST /api/radio/connect   - Connect to radio")
        print("  POST /api/radio/disconnect - Disconnect from radio")
        print("  GET  /api/radio/status    - Get connection status")
        print("  POST /api/radio/send      - Send command to radio")
        print()
        print("Press Ctrl+C to stop the server")
        print("=" * 50)

        app.run(debug=False, host=os.environ.get('FLASK_HOST', '127.0.0.1'), port=5001)

    except KeyboardInterrupt:
        print("\nServer stopped by user")
    except Exception as e:
        print(f"Error starting server: {e}")
        return 1

    return 0

if __name__ == '__main__':
    exit(main())