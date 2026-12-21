/**
 * Edit schemas for every view except Channels (which has its own dialog).
 * One entry per view: sections of records (arrays) or settings (objects) at a path in the codeplug.
 * Field kinds are the ones codeplug-file.js parseField understands.
 * Record numbers (slot positions) are never listed here: they cannot be edited.
 * Option lists come from what the radio reader emits (frontend/js/anytone-client-pure.js).
 * No DOM access, so it runs under Node for tests.
 */
(function (root) {
    'use strict';

    var ON_OFF = ['On', 'Off'];
    var RESPONSE = ['None', 'Beep Tone', 'Beep Tone & Respond'];
    var CALL_TYPE = ['Private Call', 'Group Call', 'All Call'];
    var LONG_TEXT = 64;
    var COLORS = ['Orange', 'Red', 'Yellow', 'Green', 'Turquoise', 'Blue', 'White'];

    function T(k, l, max) { return { path: k, label: l, kind: 'text', maxLen: max || LONG_TEXT }; }
    function P(k, l, re, msg, max) { return { path: k, label: l, kind: 'text', maxLen: max || LONG_TEXT, pattern: re, patternMsg: msg }; }
    function I(k, l, min, max) { return { path: k, label: l, kind: 'int', min: min, max: max }; }
    function IN(k, l, min, max) { return { path: k, label: l, kind: 'intnull', min: min, max: max }; }
    function IO(k, l, word, min, max) { return { path: k, label: l, kind: 'intor', word: word, min: min, max: max }; }
    function S(k, l, options) { return { path: k, label: l, kind: 'select', options: options }; }
    function B(k, l) { return { path: k, label: l, kind: 'bool' }; }
    function L(k, l, min, max, maxItems) { return { path: k, label: l, kind: 'intlist', min: min, max: max, maxItems: maxItems }; }
    function CSV(k, l, options) { return { path: k, label: l, kind: 'csv', options: options }; }
    function RO(k, l) { return { path: k, label: l, kind: 'text', maxLen: LONG_TEXT, readOnly: true }; }

    function arr(label, path, fields) { return { label: label, path: path, shape: 'array', fields: fields }; }
    function obj(label, path, fields) { return { label: label, path: path, shape: 'object', fields: fields }; }

    var KEY_NAMES = [
        'Off', 'Voltage', 'Power', 'Repeater', 'Reverse', 'Digital Encryption', 'Call', 'Vox',
        'V/M', 'Sub PTT', 'Scan', 'FM', 'Alarm', 'Record Switch', 'Record', 'SMS', 'Dial',
        'GPS Information', 'Monitor', 'Main Channel Switch',
        'Hot Key 1', 'Hot Key 2', 'Hot Key 3', 'Hot Key 4', 'Hot Key 5', 'Hot Key 6',
        'Work Alone', 'Nuisance Delete', 'Digital Monitor', 'Sub CH Switch', 'Priority Zone',
        'VFO Scan', 'MIC Sound Quality', 'LastCall Reply', 'Channel Type Switch', 'Ranging',
        'Roaming', 'Channel Ranging', 'Max Volume', 'Slot Switch', 'APRS Type Switch',
        'Zone Select', 'Timed Roaming Set', 'APRS Set', 'Mute Timing', 'CTC/DCS Set',
        'TBST Send', 'Bluetooth', 'GPS', 'Ch.Name', 'CDT Scan'
    ];

    var BAND_FREQ = [
        'Rx:400-480/136-174 Tx:400-480/136-174',
        'Rx:400-480/136-174 Tx:400-480/136-174 (12.5kHz only)',
        'Rx:430-440/136-174 Tx:430-440/136-174',
        'Rx:400-480/136-174 Tx:430-440/144-146',
        'Rx:440-480/136-174 Tx:440-480/136-174',
        'Rx:440-480/144-146 Tx:440-480/144-146',
        'Rx:446-447/136-174 Tx:446-447/136-174',
        'Rx:400-480/136-174 Tx:420-450/144-148',
        'Rx:400-470/136-174 Tx:400-470/136-174',
        'Rx:430-432/144-146 Tx:430-432/144-146',
        'Rx:400-480/136-174 Tx:430-450/144-148',
        'Rx:400-520/136-174 Tx:400-520/136-174',
        'Rx:400-490/136-174 Tx:400-490/136-174',
        'Rx:400-480/136-174 Tx:403-470/136-174',
        'Rx:400-520/220-225/136-174 Tx:400-520/220-225/136-174',
        'Rx:420-520/144-148 Tx:420-520/144-148',
        'Rx:430-440/144-147 Tx:430-440/144-147',
        'Rx:430-440/136-174 Tx:136-174'
    ];

    function keyField(k, l) { return S(k, l, KEY_NAMES); }

    var DTMF_CODE = /^[0-9A-D*#]*$/;
    var HEX4 = /^[0-9A-Fa-f]{4}$/;
    var STANDARDS = ['ZVEI1', 'ZVEI2', 'ZVEI3', 'PZVEI', 'DZVEI', 'PDZVEI', 'CCIR1', 'CCIR2', 'PCCIR', 'EEA',
        'EuroSignal', 'NATEL', 'MODAT', 'CCITT', 'EIA'];
    var TONE_FREQ = /^\d{2,4}(\.\d)?( Hz)?$/;

    var VIEW_SCHEMAS = {
        'analog-contacts': { title: 'Analog Contacts', sections: [
            arr('Analog address book', 'analog.analog_address_book', [
                P('phone_number', 'Phone number', DTMF_CODE, 'Use 0-9, A-D, * and #'),
                T('name', 'Name')
            ])
        ] },

        'dtmf': { title: 'DTMF', sections: [
            arr('Encode list', 'analog.dtmf.encode_list', [P('code', 'Code', DTMF_CODE, 'Use 0-9, A-D, * and #')]),
            obj('General', 'analog.dtmf.general', [
                T('interval_character', 'Interval character', 4),
                T('group_code', 'Group code', 4),
                S('decode_response', 'Decode response', ['Off', 'Beep Tone', 'Beep Tone & Respond']),
                I('pre_time_ms', 'Pre time (ms)', 0, 100000),
                I('first_digit_ms', 'First digit (ms)', 0, 100000),
                T('auto_reset_s', 'Auto reset (s)', 12),
                P('self_id', 'Self ID', DTMF_CODE, 'Use 0-9, A-D, * and #'),
                I('time_lapse_ms', 'Time lapse (ms)', 0, 100000),
                I('ptt_id_pause_s', 'PTT ID pause (s)', 0, 1000),
                S('ptt_id', 'PTT ID', ON_OFF),
                I('d_code_pause_s', 'D code pause (s)', 0, 1000),
                S('side_tone', 'Side tone', ON_OFF)
            ]),
            obj('PTT ID', 'analog.dtmf', [
                P('ptt_id_bot', 'PTT ID BOT', DTMF_CODE, 'Use 0-9, A-D, * and #'),
                P('ptt_id_eot', 'PTT ID EOT', DTMF_CODE, 'Use 0-9, A-D, * and #')
            ])
        ] },

        'five-tone': { title: '5-Tone', sections: [
            arr('Encode list', 'analog.five_tone.encode_list', [
                S('standard', 'Standard', STANDARDS),
                I('tone_time_ms', 'Tone time (ms)', 0, 10000),
                T('encode_id', 'Encode ID', 24),
                T('name', 'Name')
            ]),
            arr('Info IDs', 'analog.five_tone.info_ids', [
                S('function', 'Function', ['Squelch Off', 'Call All', 'Emergency Alarm', 'Remotely Kill', 'Remotely Stun', 'Remotely Wake Up', 'Group Call']),
                S('decode_response', 'Decode response', RESPONSE),
                T('info_id', 'Info ID', 24),
                T('name', 'Name')
            ]),
            obj('General', 'analog.five_tone.general', [
                S('decode_response', 'Decode response', RESPONSE),
                S('decode_standard', 'Decode standard', STANDARDS),
                I('decode_id_length', 'Decode ID length', 0, 100),
                I('decode_time_ms', 'Decode time (ms)', 0, 100000),
                I('decode_time2_ms', 'Decode time 2 (ms)', 0, 100000),
                I('first_delay_ms', 'First delay (ms)', 0, 100000),
                I('first_delay2_ms', 'First delay 2 (ms)', 0, 100000),
                I('pre_time_ms', 'Pre time (ms)', 0, 100000),
                I('time_lapse_ms', 'Time lapse (ms)', 0, 100000),
                IO('ptt_id', 'PTT ID', 'Off', 1, 100),
                T('auto_reset_s', 'Auto reset (s)', 12),
                S('side_tone', 'Side tone', ON_OFF),
                T('stop_code', 'Stop code', 8),
                I('stop_time_ms', 'Stop time (ms)', 0, 100000),
                T('self_id', 'Self ID', 24)
            ])
        ] },

        'two-tone': { title: '2-Tone', sections: [
            arr('Encode list', 'analog.two_tone.encode_list', [
                P('freq1', 'Frequency 1', TONE_FREQ, 'Like 600.0 Hz'),
                P('freq2', 'Frequency 2', TONE_FREQ, 'Like 600.0 Hz'),
                T('name', 'Name')
            ]),
            arr('Decode list', 'analog.two_tone.decode_list', [
                P('freq1', 'Frequency 1', TONE_FREQ, 'Like 600.0 Hz'),
                P('freq2', 'Frequency 2', TONE_FREQ, 'Like 600.0 Hz'),
                S('decode_response', 'Decode response', RESPONSE),
                T('name', 'Name')
            ]),
            obj('General', 'analog.two_tone.general', [
                T('tone1_duration_s', 'Tone 1 duration (s)', 12),
                T('tone2_duration_s', 'Tone 2 duration (s)', 12),
                T('long_tone_duration_s', 'Long tone duration (s)', 12),
                I('gap_time_ms', 'Gap time (ms)', 0, 100000),
                T('auto_reset_s', 'Auto reset (s)', 12),
                S('side_tone', 'Side tone', ON_OFF)
            ])
        ] },

        'alarm-settings': { title: 'Alarm Settings', sections: [
            obj('Analog alarm', 'common_settings.alarm_settings.analog', [
                S('alarm_type', 'Alarm type', ['Alarm', 'Transpond+Background', 'Transpond+Alarm', 'Both']),
                S('eni_type', 'ENI type', ['None', 'DTMF', '5Tone']),
                IN('emergency_id', 'Emergency ID', 1, 250),
                T('alarm_time', 'Alarm time', 12),
                T('tx_duration', 'TX duration', 12),
                T('rx_duration', 'RX duration', 12),
                IN('emergency_channel', 'Emergency channel', 1, 4000),
                S('eni_send', 'ENI send', ['Assigned Channel', 'Selected Channel']),
                IO('emergency_cycle', 'Emergency cycle', 'Continuous', 1, 255)
            ]),
            obj('Digital alarm', 'common_settings.alarm_settings.digital', [
                S('alarm_type', 'Alarm type', ['Alarm', 'Transpond+Background', 'Transpond+NoLocalAlarm', 'Transpond+LocalAlarm']),
                T('alarm_time', 'Alarm time', 12),
                T('tx_duration', 'TX duration', 12),
                T('rx_duration', 'RX duration', 12),
                IN('emergency_channel', 'Emergency channel', 1, 4000),
                S('eni_send', 'ENI send', ['Assigned Channel', 'Selected Channel']),
                IO('emergency_cycle', 'Emergency cycle', 'Continuous', 1, 255),
                S('call_type', 'Call type', CALL_TYPE),
                P('tg_dmr_id', 'TG / DMR ID', /^\d{1,8}$/, 'Digits only, up to 8', 8)
            ]),
            obj('Work alone', 'common_settings.alarm_settings.work_alone', [
                T('voice_switch_broadcast', 'Voice switch broadcast', 12),
                T('area_switch_broadcast', 'Area switch broadcast', 12),
                S('mic_broadcast', 'Mic broadcast', ['Key', 'Voice Transmit'])
            ]),
            obj('Receive alarm', 'common_settings.alarm_settings', [S('receive_alarm', 'Receive alarm', ON_OFF)])
        ] },

        'aprs': { title: 'APRS', sections: [
            obj('Digital APRS', 'common_settings.aprs.digital', [
                T('tx_frequency', 'TX frequency', 16),
                T('tx_delay', 'TX delay', 12),
                S('send_sub_tone', 'Send sub tone', ['Off', 'CTCSS', 'DCS']),
                T('manual_tx_interval', 'Manual TX interval', 12),
                T('auto_tx_interval', 'Auto TX interval', 12),
                S('fixed_beacon', 'Fixed beacon', ON_OFF),
                T('latitude', 'Latitude', 24),
                T('longitude', 'Longitude', 24),
                T('dest_callsign', 'Destination callsign', 12),
                I('dest_ssid', 'Destination SSID', 0, 15),
                T('your_callsign', 'Your callsign', 12),
                I('ssid', 'SSID', 0, 15),
                T('signal_path', 'Signal path'),
                T('symbol_table', 'Symbol table', 4),
                T('map_icon', 'Map icon', 24),
                S('tx_power', 'TX power', ['Low', 'Mid', 'High', 'Turbo']),
                T('prewave_time', 'Prewave time', 12),
                S('roaming_support', 'Roaming support', ON_OFF),
                S('repeater_delay', 'Repeater delay', ['Off', '100ms', '300ms', '1000ms']),
                T('display_time', 'Display time', 12),
                I('altitude_ft', 'Altitude (ft)', -2000, 100000),
                CSV('other_options', 'Other options', ['Position', 'MIC-E', 'Object', 'Item', 'Message', 'WX Report', 'NMEA Report', 'Status Report', 'Other']),
                CSV('report_channels', 'Report channels'),
                T('sending_text', 'Sending text', 80),
                T('gps_template', 'GPS template', 80)
            ]),
            arr('Digital APRS talk groups', 'common_settings.aprs.digital.tg_list', [
                T('tg', 'Talk group', 12),
                S('call_type', 'Call type', CALL_TYPE),
                S('slot', 'Slot', ['Channel Slot', 'Slot 1', 'Slot 2'])
            ]),
            arr('Analog APRS TX frequencies', 'common_settings.aprs.analog.analog_tx_frequencies', [T('frequency', 'Frequency', 16)]),
            arr('Analog APRS receive list', 'common_settings.aprs.analog.analog_rx_list', [
                S('receive_allow', 'Receive allow', ON_OFF),
                T('callsign', 'Callsign', 12),
                IO('ssid', 'SSID', 'Off', 0, 15)
            ])
        ] },

        'auto-repeater-offset': { title: 'Auto Repeater Offset', sections: [
            arr('Offsets', 'common_settings.auto_repeater_offsets', [
                P('offset_mhz', 'Offset (MHz)', /^-?\d+(\.\d{1,4})?$/, 'MHz with up to 4 decimals', 12)
            ])
        ] },

        'device-info': { title: 'Device Information', sections: [
            obj('Device', 'common_settings.device_information', [
                T('model', 'Model', 32), T('firmware', 'Firmware', 32), T('radio_type', 'Radio type', 32)
            ]),
            obj('Read information', 'metadata', [
                T('radio_model', 'Radio model', 32), T('firmware', 'Firmware', 32), T('read_timestamp', 'Read time', 40)
            ])
        ] },

        'fm': { title: 'FM Radio', sections: [
            arr('FM channels', 'common_settings.fm.channels', [
                P('frequency', 'Frequency', /^\d{2,3}(\.\d{1,2})?( MHz)?$/, 'Like 98.10 MHz', 12),
                B('scan', 'Scan')
            ])
        ] },

        'gps-roaming': { title: 'GPS Roaming', sections: [
            obj('GPS roaming', 'common_settings.gps_roaming', [
                IN('roaming_zone', 'Roaming zone', 1, 64),
                S('auto_roaming', 'Auto roaming', ON_OFF),
                S('timed_roaming_start', 'Timed roaming start', ['Out Of Range', 'Fixed Time']),
                S('repeater_check', 'Repeater check', ON_OFF),
                T('repeater_check_interval', 'Repeater check interval', 12),
                I('repeater_check_reconnections', 'Repeater check reconnections', 3, 5),
                S('alert_out_of_range', 'Alert out of range', ['Off', 'Bell', 'Voice']),
                I('out_of_range_reminder', 'Out of range reminder', 0, 255)
            ])
        ] },

        'hot-key': { title: 'Hot Key', sections: [
            arr('Hot keys', 'common_settings.hot_key.hot_keys', [
                RO('name', 'Key'),
                S('mode', 'Mode', ['Call', 'Menu']),
                S('menu', 'Menu', ['Off', 'SMS', 'New SMS', 'Hot Text', 'Received SMS', 'Send SMS', 'Contact List', 'Manual Dial',
                    'Call Log', 'Dialed Call', 'Received Call', 'Missed Call', 'Zone', 'Radio Set']),
                S('call_type', 'Call type', ['Analog', 'Digital', 'Off']),
                S('digital_call_type', 'Digital call type', ['Group Call', 'Private Call', 'All Call', 'Hot Text', 'Call Tip', 'State Information', 'Off']),
                IN('state_content', 'State content', 1, 32),
                IN('call_object', 'Call object', 1, 10000)
            ]),
            arr('Analog quick calls', 'common_settings.hot_key.analog_quick_calls', [
                S('type', 'Type', ['Off', 'DTMF', '2Tone', '5Tone']),
                I('call_id', 'Call ID', 0, 250)
            ]),
            arr('State information', 'common_settings.hot_key.state_information', [T('text', 'Text', 32)])
        ] },

        'local-info': { title: 'Local Information', sections: [
            obj('Local information', 'common_settings.local_information', [
                T('serial_number', 'Serial number', 32), T('production_date', 'Production date', 32),
                T('manufacture_code', 'Manufacture code', 32), T('stock_date', 'Stock date', 32),
                T('sell_date', 'Sell date', 32), T('seller', 'Seller', 32),
                T('band_select_password', 'Band select password', 32), T('program_password', 'Program password', 32),
                T('area_code', 'Area code', 32), T('dealer_code', 'Dealer code', 32),
                T('maintained_date', 'Maintained date', 32), T('maintained_desc', 'Maintained description', 64),
                { path: 'band_frequency', label: 'Band frequency', kind: 'select', options: BAND_FREQ, sets: { band_frequency_index: 'optionIndex' } },
                S('chinese_mode', 'Chinese mode', ON_OFF),
                S('band_select', 'Band select', ON_OFF)
            ])
        ] },

        'optional-settings': { title: 'Optional Settings', sections: [
            obj('Display', 'common_settings.optional_settings', [
                S('display_mode', 'Display mode', ['Channel', 'Frequency']),
                I('display_brightness', 'Display brightness', 0, 10),
                S('backlight_duration', 'Backlight duration', ['Always', '5s', '10s', '15s', '20s', '25s', '30s', '1m', '2m', '3m', '4m', '5m', '15m', '30m', '45m', '60m']),
                S('power_on_interface', 'Power on interface', ['Default', 'Custom Char', 'Custom Picture']),
                S('time_display', 'Time display', ON_OFF),
                S('separate_display', 'Separate display', ON_OFF),
                T('time_zone', 'Time zone', 12),
                S('call_display_mode', 'Call display mode', ['Name', 'Call Sign']),
                S('call_sign_color', 'Call sign display color', COLORS),
                S('show_current_contact', 'Show current contact', ON_OFF),
                S('show_last_heard', 'Show last heard name', ON_OFF),
                S('keep_last_caller', 'Channel switching last caller', ON_OFF)
            ]),
            obj('Sound', 'common_settings.optional_settings', [
                S('key_tone', 'Key tone', ['Ring', 'Off']),
                S('call_alert', 'Call alert', ['Ring', 'None']),
                S('call_tone', 'Talk permit', ['Off', 'Digital', 'Analog', 'Digital&Analog']),
                S('sms_alert', 'SMS alert', ['Ring', 'Off']),
                S('idle_channel_tone', 'Idle channel tone', ON_OFF),
                S('startup_sound', 'Startup sound', ON_OFF),
                S('call_end_prompt', 'Call end prompt', ON_OFF),
                S('enhance_sound', 'Enhance sound', ON_OFF),
                I('mic_gain', 'Mic gain', 0, 10),
                IO('max_volume', 'Max volume', 'Indoors', 1, 8),
                IO('max_headphone_vol', 'Max headphone volume', 'Indoors', 1, 8),
                S('volume_change_prompt', 'Volume change prompt', ON_OFF),
                IO('key_tone_level', 'Key tone volume level', 'Adjustable', 1, 15),
                IO('vox_level', 'VOX level', 'Off', 1, 10),
                T('vox_delay', 'VOX delay', 12),
                S('vox_detection', 'VOX detection', ['Built-in Mic', 'External Mic', 'Both']),
                S('tbst', 'TBST', ['1000Hz', '1450Hz', '1750Hz', '2100Hz'])
            ]),
            obj('Keys', 'common_settings.optional_settings', [
                keyField('pf1_short', 'PF1 short'), keyField('pf2_short', 'PF2 short'), keyField('pf3_short', 'PF3 short'),
                keyField('p1_short', 'P1 short'), keyField('p2_short', 'P2 short'),
                keyField('pf1_long', 'PF1 long'), keyField('pf2_long', 'PF2 long'), keyField('pf3_long', 'PF3 long'),
                keyField('p1_long', 'P1 long'), keyField('p2_long', 'P2 long'),
                T('long_key_time', 'Long key time', 12),
                S('key_lock', 'Key lock', ['Auto', 'Man']),
                S('knob_lock', 'Knob lock', ON_OFF),
                S('keyboard_lock', 'Keyboard lock', ON_OFF),
                S('side_key_lock', 'Side key lock', ON_OFF),
                S('profession_lock', 'Profession lock key', ON_OFF)
            ]),
            obj('GPS and remote', 'common_settings.optional_settings', [
                S('gps', 'GPS', ON_OFF),
                S('gps_mode', 'GPS mode', ['GPS', 'BDS', 'GPS+BDS', 'GLONASS', 'GPS+GLONASS', 'BDS+GLONASS', 'GPS+BDS+GLONASS']),
                S('get_gps', 'Get GPS', ON_OFF),
                T('ranging_interval', 'Ranging interval', 12),
                S('ranging_display', 'Ranging display', ['Meters', 'Feet']),
                S('gps_template', 'GPS template information', ON_OFF),
                S('remote_stun_kill', 'Remote stun/kill', ON_OFF),
                S('remote_monitor', 'Remote monitor', ON_OFF),
                S('man_down', 'Man down', ON_OFF),
                T('man_down_delay', 'Man down delay', 12)
            ]),
            obj('Radio', 'common_settings.optional_settings', [
                S('auto_shutdown', 'Auto shutdown', ['Off', '10min', '30min', '60min', '120min']),
                S('tot', 'TOT', ['Off', '30s', '60s', '90s', '120s', '150s', '180s', '210s', '240s']),
                S('language', 'Language', ['German', 'English']),
                S('power_on_password', 'Power on password', ON_OFF),
                S('power_save', 'Power save', ['Off', '1:1', '2:1']),
                S('freq_step', 'Frequency step', ['2.5K', '5K', '6.25K', '10K', '12.5K', '20K', '25K', '30K', '50K']),
                S('main_channel', 'Main channel', ['A', 'B']),
                S('sub_channel_mode', 'Sub channel mode', ON_OFF),
                S('work_mode', 'Work mode', ['Professional', 'Amateur']),
                S('vfo_mr_a', 'VFO/MR A', ['VFO', 'MEM']),
                S('vfo_mr_b', 'VFO/MR B', ['VFO', 'MEM']),
                S('fm_mode', 'FM mode', ['VFO', 'MEM']),
                I('fm_work_channel', 'FM work channel', 0, 100),
                S('fm_monitor', 'FM monitor', ON_OFF),
                IO('squelch_a', 'Squelch A', 'Off', 1, 9),
                IO('squelch_b', 'Squelch B', 'Off', 1, 9),
                S('record_function', 'Record function', ON_OFF),
                T('record_delay', 'Record delay', 12),
                S('dtmf_tx_time', 'DTMF TX time', ['50ms', '100ms', '200ms', '300ms', '500ms']),
                T('menu_exit_time', 'Menu exit time', 12)
            ]),
            obj('Digital', 'common_settings.optional_settings', [
                S('digital_monitor', 'Digital monitor', ['Off', 'Single Slot', 'Double Slot']),
                S('digital_monitor_cc', 'Digital monitor CC', ['Same', 'Any']),
                S('digital_monitor_id', 'Digital monitor ID', ['Same', 'Any']),
                S('monitor_slot_hold', 'Monitor slot hold', ON_OFF),
                S('last_caller', 'Last caller', ['Off', 'Display ID', 'Display Callsign', 'Show Both']),
                T('group_call_hold', 'Group call hold', 12),
                T('person_call_hold', 'Person call hold', 12),
                T('analog_call_hold', 'Analog call hold', 12),
                S('call_maintained', 'Call maintained', ON_OFF),
                S('filter_own_id', 'Filter own ID', ON_OFF),
                S('sms_format', 'SMS format', ['Motorola', 'Hytera', 'DMR']),
                S('digi_call_reset_tone', 'Digi call reset tone', ON_OFF),
                S('ste_type', 'STE type', ['Off', 'Silent', '120\u00b0', '180\u00b0', '240\u00b0']),
                S('ste_no_signal', 'STE no signal', ['Off', '55.2Hz', '259.2Hz']),
                T('ste_time', 'STE time', 12),
                T('prewave_time', 'Prewave time', 12),
                T('wake_head_period', 'Wake head period', 12),
                S('vfo_scan_type', 'VFO scan type', ['TO', 'CO', 'SE'])
            ]),
            obj('Repeater and scan', 'common_settings.optional_settings', [
                S('auto_repeater_a', 'Auto repeater A', ['Off', 'Positive', 'Negative']),
                S('auto_repeater_b', 'Auto repeater B', ['Off', 'Positive', 'Negative']),
                IO('auto_repeater1_uhf', 'Auto repeater 1 UHF', 'Off', 1, 250),
                IO('auto_repeater1_vhf', 'Auto repeater 1 VHF', 'Off', 1, 250),
                IO('auto_repeater2_uhf', 'Auto repeater 2 UHF', 'Off', 1, 250),
                IO('auto_repeater2_vhf', 'Auto repeater 2 VHF', 'Off', 1, 250),
                T('vfo_scan_start_uhf', 'VFO scan start UHF', 20), T('vfo_scan_end_uhf', 'VFO scan end UHF', 20),
                T('vfo_scan_start_vhf', 'VFO scan start VHF', 20), T('vfo_scan_end_vhf', 'VFO scan end VHF', 20)
            ]),
            obj('Zones', 'common_settings.optional_settings', [
                I('zone_a', 'Zone A', 0, 250), I('zone_b', 'Zone B', 0, 250),
                S('default_startup_ch', 'Default startup channel', ON_OFF),
                I('startup_zone_a', 'Startup zone A', 0, 250), I('startup_zone_b', 'Startup zone B', 0, 250),
                IO('startup_channel_a', 'Startup channel A', 'VFO', 1, 4000),
                IO('startup_channel_b', 'Startup channel B', 'VFO', 1, 4000),
                IO('priority_zone_a', 'Priority zone A', 'Off', 1, 250),
                IO('priority_zone_b', 'Priority zone B', 'Off', 1, 250)
            ])
        ] },

        'roaming-channel': { title: 'Roaming Channel', sections: [
            arr('Roaming channels', 'common_settings.roaming_channels', [
                T('name', 'Name'),
                { path: 'rx_frequency', label: 'RX frequency (MHz)', kind: 'freq' },
                { path: 'tx_frequency', label: 'TX frequency (MHz)', kind: 'freq' },
                IN('color_code', 'Color code', 0, 15),
                { path: 'slot', label: 'Slot', kind: 'select', options: [1, 2], nullable: true }
            ])
        ] },

        'roaming-zone': { title: 'Roaming Zone', sections: [
            arr('Roaming zones', 'common_settings.roaming_zones', [
                T('name', 'Name'),
                L('roaming_channels', 'Roaming channels (numbers, comma separated)', 1, 250, 64)
            ])
        ] },

        'scanlist': { title: 'Scan List', sections: [
            arr('Scan lists', 'common_settings.scan_lists', [
                T('name', 'Name'),
                S('priority_ch_select', 'Priority channel select', ['Both', 'Off']),
                IN('priority_ch1', 'Priority channel 1', 1, 4000),
                IN('priority_ch2', 'Priority channel 2', 1, 4000),
                T('look_back_a', 'Look back A', 12),
                T('look_back_b', 'Look back B', 12),
                T('dropout_delay', 'Dropout delay', 12),
                T('dwell_time', 'Dwell time', 12),
                S('revert', 'Revert', ['Selected', 'Selected+TalkBack', 'Priority Ch1', 'Priority Ch2', 'Last Called', 'Last Used',
                    'Priority Ch1+TalkBack', 'Priority Ch2+TalkBack']),
                L('channels', 'Channels (numbers, comma separated)', 1, 4000, 50)
            ])
        ] },

        'zone': { title: 'Zone', sections: [
            arr('Zones', 'common_settings.zones', [
                T('name', 'Name'),
                L('channels', 'Channels (numbers, comma separated)', 1, 4000, 250)
            ])
        ] },

        'contacts': { title: 'Contacts', sections: [
            arr('Contacts', 'digital.contacts', [
                T('name', 'Name'),
                P('dmr_id', 'DMR ID', /^\d{1,8}$/, 'Digits only, up to 8', 8),
                S('call_type', 'Call type', CALL_TYPE),
                S('call_alert', 'Call alert', ['None', 'Ring', 'Online Alert'])
            ])
        ] },

        'digital-contacts': { title: 'Digital Contacts', sections: [
            arr('Digital contacts', 'digital.digital_contacts', [
                P('dmr_id', 'DMR ID', /^\d{1,8}$/, 'Digits only, up to 8', 8),
                T('name', 'Name'),
                S('call_type', 'Call type', ['Private Call', 'All Call'])
            ])
        ] },

        'encryption': { title: 'Encryption', sections: [
            arr('Basic keys', 'digital.encryption', [P('key', 'Key (4 hex)', HEX4, '4 hex digits')]),
            arr('Enhanced keys', 'digital.enhanced_encryption', [P('key', 'Key (4 hex)', HEX4, '4 hex digits')]),
            arr('ARC4 keys', 'digital.arc4_encryption', [P('key', 'Key (10 hex)', /^[0-9A-Fa-f]{10}$/, '10 hex digits', 10)]),
            arr('AES keys', 'digital.aes_encryption', [
                I('encryption_id', 'Encryption ID', 0, 65535),
                P('key', 'Key (hex)', /^[0-9A-Fa-f]{1,64}$/, 'Up to 64 hex digits', 64)
            ])
        ] },

        'friends-list': { title: 'Friends List', sections: [
            arr('Friends', 'digital.friends_list', [
                T('name', 'Name'),
                P('dmr_id', 'DMR ID', /^\d{1,8}$/, 'Digits only, up to 8', 8)
            ])
        ] },

        'master-id': { title: 'Master ID', sections: [
            obj('Master ID', 'digital.master_id', [
                P('dmr_id', 'DMR ID', /^\d{1,8}$/, 'Digits only, up to 8', 8),
                T('name', 'Name')
            ])
        ] },

        'prefab-sms': { title: 'Prefabricated SMS', sections: [
            arr('Messages', 'digital.prefabricated_sms', [T('text', 'Text', 100)])
        ] },

        'radio-id-list': { title: 'Radio ID List', sections: [
            arr('Radio IDs', 'digital.radio_id_list', [
                P('dmr_id', 'DMR ID', /^\d{1,8}$/, 'Digits only, up to 8', 8),
                T('name', 'Name')
            ])
        ] },

        'rx-group-list': { title: 'RX Group List', sections: [
            arr('RX group lists', 'digital.rx_group_list', [
                T('name', 'Name'),
                L('members', 'Members (contact numbers, comma separated)', 1, 10000, 64)
            ])
        ] },

        'talk-alias': { title: 'Talk Alias', sections: [
            obj('Talk alias', 'digital.talk_alias_settings', [
                S('send_talker_alias', 'Send talker alias', ON_OFF),
                S('alias_display_priority', 'Alias display priority', ['Off', 'Contact Alias', 'Air Alias']),
                S('alias_data_format', 'Alias data format', ['ISO 8', 'ISO 7', 'Unicode'])
            ])
        ] }
    };

    /* Row rules by section path. Fixed lists have a set number of slots in the radio. */
    var FIXED = ['common_settings.hot_key.hot_keys', 'common_settings.hot_key.analog_quick_calls',
        'common_settings.aprs.digital.tg_list', 'common_settings.aprs.analog.analog_tx_frequencies',
        'common_settings.aprs.analog.analog_rx_list', 'common_settings.fm.channels'];
    var MAX_ROWS = { 'common_settings.zones': 250, 'common_settings.scan_lists': 250, 'digital.rx_group_list': 250,
        'common_settings.roaming_zones': 64, 'common_settings.roaming_channels': 250, 'digital.prefabricated_sms': 100 };
    var NO_NUMBER = ['digital.digital_contacts', 'digital.friends_list'];
    Object.keys(VIEW_SCHEMAS).forEach(function (v) {
        VIEW_SCHEMAS[v].sections.forEach(function (sec) {
            if (sec.shape !== 'array') return;
            if (FIXED.indexOf(sec.path) !== -1) sec.fixed = true;
            if (MAX_ROWS[sec.path]) sec.maxRows = MAX_ROWS[sec.path];
            if (NO_NUMBER.indexOf(sec.path) !== -1) sec.noNumber = true;
        });
    });

    var api = { VIEW_SCHEMAS: VIEW_SCHEMAS, KEY_NAMES: KEY_NAMES, BAND_FREQ: BAND_FREQ };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.viewSchemas = api;
})(typeof window !== 'undefined' ? window : this);
