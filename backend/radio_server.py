#!/usr/bin/env python3
"""
Radio Serial Communication Server
Handles serial communication with ham radios
"""

from flask import Flask, jsonify, request
from flask_cors import CORS
import serial
import serial.tools.list_ports
import json
import os
import threading
import time

app = Flask(__name__)
CORS(app, origins=['http://localhost:5001', 'http://127.0.0.1:5001',
                   'http://localhost:8001', 'http://127.0.0.1:8001'])

class RadioConnection:
    def __init__(self):
        self.connection = None
        self.is_connected = False
        self.port = None
        self.baudrate = 9600
        self.timeout = 1.0

    def get_available_ports(self):
        """Get list of available serial ports"""
        ports = []
        for port in serial.tools.list_ports.comports():
            ports.append({
                'device': port.device,
                'description': port.description,
                'hwid': port.hwid
            })
        return ports

    def connect(self, port, baudrate=9600):
        """Connect to radio on specified port"""
        try:
            if self.is_connected:
                self.disconnect()

            self.connection = serial.Serial(
                port=port,
                baudrate=baudrate,
                timeout=self.timeout,
                parity=serial.PARITY_NONE,
                stopbits=serial.STOPBITS_ONE,
                bytesize=serial.EIGHTBITS
            )

            self.port = port
            self.baudrate = baudrate
            self.is_connected = True

            return True

        except Exception as e:
            print(f"Connection error: {e}")
            self.is_connected = False
            return False

    def disconnect(self):
        """Disconnect from radio"""
        try:
            if self.connection:
                self.connection.close()
            self.connection = None
            self.is_connected = False
            self.port = None
            return True
        except Exception as e:
            print(f"Disconnect error: {e}")
            return False

    def send_command(self, command):
        """Send command to radio"""
        if not self.is_connected:
            return None

        try:
            self.connection.write(command.encode())
            response = self.connection.read(1024)
            return response.decode('utf-8', errors='ignore')
        except Exception as e:
            print(f"Send command error: {e}")
            return None

    def get_status(self):
        """Get connection status"""
        return {
            'connected': self.is_connected,
            'port': self.port,
            'baudrate': self.baudrate
        }

# Global radio connection instance
radio = RadioConnection()

@app.route('/api/radio/ports', methods=['GET'])
def get_ports():
    """Get available serial ports"""
    try:
        ports = radio.get_available_ports()
        return jsonify({'success': True, 'ports': ports})
    except Exception as e:
        app.logger.exception('Request failed')
        return jsonify({'success': False, 'error': 'Request failed, see the server log'}), 500

@app.route('/api/radio/connect', methods=['POST'])
def connect_radio():
    """Connect to radio"""
    try:
        data = request.get_json()
        port = data.get('port')
        baudrate = data.get('baudrate', 9600)

        if not port:
            return jsonify({'success': False, 'error': 'Port is required'}), 400

        success = radio.connect(port, baudrate)

        if success:
            return jsonify({
                'success': True,
                'message': f'Connected to radio on {port}',
                'status': radio.get_status()
            })
        else:
            return jsonify({
                'success': False,
                'error': 'Failed to connect to radio'
            }), 500

    except Exception as e:
        app.logger.exception('Request failed')
        return jsonify({'success': False, 'error': 'Request failed, see the server log'}), 500

@app.route('/api/radio/disconnect', methods=['POST'])
def disconnect_radio():
    """Disconnect from radio"""
    try:
        success = radio.disconnect()

        if success:
            return jsonify({
                'success': True,
                'message': 'Disconnected from radio',
                'status': radio.get_status()
            })
        else:
            return jsonify({
                'success': False,
                'error': 'Failed to disconnect'
            }), 500

    except Exception as e:
        app.logger.exception('Request failed')
        return jsonify({'success': False, 'error': 'Request failed, see the server log'}), 500

@app.route('/api/radio/status', methods=['GET'])
def get_radio_status():
    """Get radio connection status"""
    try:
        return jsonify({
            'success': True,
            'status': radio.get_status()
        })
    except Exception as e:
        app.logger.exception('Request failed')
        return jsonify({'success': False, 'error': 'Request failed, see the server log'}), 500

@app.route('/api/radio/send', methods=['POST'])
def send_command():
    """Send command to radio. Off unless ALLOW_RADIO_SEND=1, because it takes raw text from any client."""
    if os.environ.get('ALLOW_RADIO_SEND') != '1':
        return jsonify({'success': False, 'error': 'Raw radio commands are disabled'}), 403
    try:
        data = request.get_json()
        command = data.get('command')

        if not command:
            return jsonify({'success': False, 'error': 'Command is required'}), 400

        if not radio.is_connected:
            return jsonify({'success': False, 'error': 'Radio not connected'}), 400

        response = radio.send_command(command)

        return jsonify({
            'success': True,
            'response': response
        })

    except Exception as e:
        app.logger.exception('Request failed')
        return jsonify({'success': False, 'error': 'Request failed, see the server log'}), 500

if __name__ == '__main__':
    print("Starting Radio Serial Server...")
    print(f"Available ports: {radio.get_available_ports()}")
    app.run(host=os.environ.get('FLASK_HOST', '127.0.0.1'), port=5001, debug=False)