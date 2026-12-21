/**
 * Tooltip text for every editable field, in one place so it is easy to review and edit.
 * Keyed by field path (the schema `path`). A "viewName.path" key overrides the plain key
 * for one view. Units and valid ranges are added automatically from the schema by
 * describe(), so do not repeat them here.
 * No DOM access, so it runs under Node for tests.
 */
(function (root) {
    'use strict';

    var TEXT = {
        /* shared */
        name: 'Label shown on the radio for this entry.',
        text: 'Text stored in this slot.',
        dmr_id: 'DMR radio ID. A number up to 16777215 that identifies a radio or talkgroup on the network.',
        call_type: 'Private Call goes to one radio, Group Call to a talkgroup, All Call to every radio on the channel.',
        call_alert: 'How the radio signals an incoming call from this contact.',
        decode_response: 'What the radio does after it decodes a matching call: nothing, a beep, or a beep and a reply.',
        side_tone: 'Plays the signalling tones through your own speaker while they are sent.',
        self_id: 'ID this radio sends and answers to.',
        key: 'Encryption key as hexadecimal digits. Both radios must hold the same key.',
        tx_frequency: 'Transmit frequency in MHz.',
        rx_frequency: 'Receive frequency in MHz.',
        frequency: 'Frequency in MHz.',
        slot: 'DMR time slot, 1 or 2.',
        color_code: 'DMR color code. Must match the repeater.',
        channels: 'Channel numbers in this list, separated by commas.',
        members: 'Contact numbers in this group, separated by commas.',
        callsign: 'Station callsign.',
        ssid: 'Secondary station ID that tells apart several stations with one callsign.',
        freq1: 'First tone frequency in Hz.',
        freq2: 'Second tone frequency in Hz.',
        scan: 'Include this entry when scanning.',

        /* DTMF and five-tone */
        phone_number: 'DTMF digits to send. Use 0-9, A-D, * and #.',
        code: 'DTMF code to send. Use 0-9, A-D, * and #.',
        interval_character: 'Character that stands for a repeated digit in a DTMF string.',
        group_code: 'Character that calls every radio in the group.',
        pre_time_ms: 'Delay between pressing PTT and the first tone, so the receiver can open its squelch.',
        first_digit_ms: 'How long the first DTMF digit lasts. Longer tones help noisy links.',
        auto_reset_s: 'Time after which the decoder resets by itself.',
        time_lapse_ms: 'Length of each DTMF digit tone.',
        ptt_id_pause_s: 'Pause between sending the PTT ID and the voice.',
        ptt_id: 'Send an ID code when PTT is pressed or released.',
        d_code_pause_s: 'Pause after the D code.',
        ptt_id_bot: 'Code sent when PTT is pressed (beginning of transmission).',
        ptt_id_eot: 'Code sent when PTT is released (end of transmission).',
        standard: 'Five-tone standard that sets the tone frequencies. Must match the other radios.',
        tone_time_ms: 'Length of each tone.',
        encode_id: 'ID digits this radio sends.',
        function: 'Action the radio takes when it receives this ID.',
        info_id: 'ID digits that trigger this function.',
        decode_standard: 'Five-tone standard used to decode incoming calls.',
        decode_id_length: 'Number of digits in an incoming ID.',
        decode_time_ms: 'Length of each tone when decoding.',
        decode_time2_ms: 'Length of the second tone when decoding.',
        first_delay_ms: 'Delay before the first tone is sent.',
        first_delay2_ms: 'Delay before the second tone is sent.',
        stop_code: 'Code that ends a call.',
        stop_time_ms: 'Length of the stop code tone.',

        /* two-tone */
        tone1_duration_s: 'How long the first tone plays.',
        tone2_duration_s: 'How long the second tone plays.',
        long_tone_duration_s: 'How long the long tone plays.',
        gap_time_ms: 'Silence between tones.',

        /* alarm */
        alarm_type: 'What the radio does when the emergency key is pressed.',
        eni_type: 'Type of emergency number information sent with the alarm.',
        emergency_id: 'Emergency ID sent with the alarm.',
        alarm_time: 'How long the alarm runs.',
        tx_duration: 'How long the radio transmits during the alarm.',
        rx_duration: 'How long the radio listens during the alarm.',
        emergency_channel: 'Channel number the radio uses for alarms. Empty uses the current channel.',
        eni_send: 'Send the emergency number information with the alarm.',
        emergency_cycle: 'Number of alarm cycles.',
        tg_dmr_id: 'Talkgroup or radio ID that receives the digital alarm.',
        voice_switch_broadcast: 'Time between voice announcements when the Work Alone switch is on.',
        area_switch_broadcast: 'Time between announcements when the area switch changes.',
        mic_broadcast: 'Open the microphone during a Work Alone alarm.',
        receive_alarm: 'Show and sound alarms received from other radios.',

        /* APRS */
        tx_delay: 'Wait before an APRS beacon is sent.',
        send_sub_tone: 'Send CTCSS/DCS with the beacon, so repeaters that need a tone open.',
        manual_tx_interval: 'Minimum time between beacons sent by hand.',
        auto_tx_interval: 'Time between automatic beacons. Empty or 0 turns automatic beacons off.',
        fixed_beacon: 'Send a fixed position instead of the GPS fix.',
        latitude: 'Fixed latitude in degrees. Negative values are south.',
        longitude: 'Fixed longitude in degrees. Negative values are west.',
        dest_callsign: 'APRS destination callsign.',
        dest_ssid: 'SSID of the APRS destination callsign.',
        your_callsign: 'Your own callsign sent with each beacon.',
        signal_path: 'Digipeater path for the beacon, for example WIDE1-1,WIDE2-1.',
        symbol_table: 'APRS symbol table, / (primary) or \\ (alternate).',
        map_icon: 'APRS symbol shown on maps.',
        tx_power: 'Transmit power for the beacon.',
        prewave_time: 'Preamble sent before the signal so the receiver wakes up.',
        roaming_support: 'Follow the radio across repeater zones while beaconing.',
        repeater_delay: 'Extra wait for slow repeaters before the beacon is sent.',
        display_time: 'How long a received APRS message stays on screen.',
        altitude_ft: 'Altitude sent with the beacon, in feet.',
        other_options: 'Extra data added to the beacon. Tick the ones you want.',
        report_channels: 'Channels that send APRS reports.',
        sending_text: 'Free text sent with the beacon.',
        gps_template: 'Template for the position text in each beacon.',
        tg: 'Talkgroup that receives the beacon.',
        receive_allow: 'Whether beacons from this station are shown.',

        /* misc lists */
        offset_mhz: 'Transmit offset applied automatically for repeater channels, in MHz.',
        model: 'Radio model reported by the radio. Read only.',
        firmware: 'Firmware version reported by the radio. Read only.',
        radio_type: 'Radio type reported by the radio. Read only.',
        radio_model: 'Model of the radio the codeplug was read from. Read only.',
        read_timestamp: 'When the codeplug was read from the radio. Read only.',

        /* GPS roaming */
        roaming_zone: 'Zone used for automatic roaming.',
        auto_roaming: 'Switch to another repeater by itself when the signal is lost.',
        timed_roaming_start: 'Start roaming at a set time.',
        repeater_check: 'Check that the repeater is still in range.',
        repeater_check_interval: 'Time between repeater checks.',
        repeater_check_reconnections: 'Number of reconnect tries before the radio gives up.',
        alert_out_of_range: 'How the radio warns you that it left repeater range.',
        out_of_range_reminder: 'Number of times the out of range warning repeats.',
        roaming_channels: 'Roaming channel numbers in this zone, separated by commas.',

        /* hot keys */
        mode: 'Whether this hot key works in analog or digital mode.',
        menu: 'Menu action started by this hot key.',
        digital_call_type: 'Kind of digital call this hot key starts.',
        state_content: 'Number of the status message sent.',
        call_object: 'Contact number this hot key calls.',
        type: 'Kind of quick call.',
        call_id: 'ID called by this quick call.',

        /* local info */
        serial_number: 'Radio serial number.',
        production_date: 'Date the radio was made.',
        manufacture_code: 'Manufacturer code.',
        stock_date: 'Date the radio went into stock.',
        sell_date: 'Date the radio was sold.',
        seller: 'Seller name.',
        band_select_password: 'Password that unlocks the band selection.',
        program_password: 'Password asked for before the radio can be programmed.',
        area_code: 'Sales area code.',
        dealer_code: 'Dealer code.',
        maintained_date: 'Date of the last service.',
        maintained_desc: 'Notes about the last service.',
        band_frequency: 'Frequency bands the radio can receive and transmit on.',
        chinese_mode: 'Show the menus in Chinese.',
        band_select: 'Allow the band to be chosen.',

        /* optional settings */
        display_mode: 'Colors used on the display.',
        display_brightness: 'Screen brightness. 0 is dimmest.',
        backlight_duration: 'How long the backlight stays on after a key press.',
        power_on_interface: 'Screen shown when the radio starts.',
        time_display: 'Show the clock on the main screen.',
        separate_display: 'Show channel A and B on separate lines.',
        time_zone: 'Offset from UTC used for the clock.',
        key_tone: 'Beep when a key is pressed.',
        call_tone: 'Tone played for an incoming call.',
        sms_alert: 'Tone played for a new text message.',
        idle_channel_tone: 'Tone played when the channel becomes free.',
        startup_sound: 'Sound played at power on.',
        call_end_prompt: 'Tone played when a call ends.',
        enhance_sound: 'Boost speaker clarity.',
        mic_gain: 'Microphone sensitivity. 0 is lowest.',
        max_volume: 'Highest speaker volume.',
        max_headphone_vol: 'Highest headphone volume.',
        volume_change_prompt: 'Beep when the volume changes.',
        vox_level: 'How loud speech must be to start a VOX transmission.',
        vox_delay: 'How long VOX keeps transmitting after speech stops.',
        vox_detection: 'What VOX listens for.',
        tbst: 'Tone burst frequency sent to open some repeaters.',
        long_key_time: 'How long a key is held to count as a long press.',
        key_lock: 'Lock the keypad automatically.',
        gps: 'Turn the GPS receiver on.',
        gps_mode: 'Satellite system the GPS receiver uses.',
        get_gps: 'Allow the position to be requested remotely.',
        remote_stun_kill: 'Allow the radio to be disabled remotely.',
        remote_monitor: 'Allow the radio to be opened for listening remotely.',
        man_down: 'Raise an alarm when the radio lies still or tilts for a while.',
        man_down_delay: 'How long the radio must be still before the alarm starts.',
        auto_shutdown: 'Switch the radio off after this much idle time.',
        tot: 'Time out timer: the longest a single transmission may last.',
        language: 'Menu language.',
        power_on_password: 'Ask for a password at power on.',
        power_save: 'Reduce power use while idle.',
        freq_step: 'Step used when you tune a frequency by hand.',
        main_channel: 'Which side is the main channel.',
        sub_channel_mode: 'Allow a second channel to be watched.',
        work_mode: 'Channel mode or frequency (VFO) mode.',
        vfo_mr_a: 'Channel A works as VFO or memory channel.',
        vfo_mr_b: 'Channel B works as VFO or memory channel.',
        fm_mode: 'FM broadcast radio mode.',
        fm_work_channel: 'FM broadcast channel in use.',
        fm_monitor: 'Listen to FM broadcast while the radio is idle.',
        squelch_a: 'Squelch level for channel A. Higher blocks more weak signals.',
        squelch_b: 'Squelch level for channel B. Higher blocks more weak signals.',
        record_function: 'Record calls to the radio.',
        dtmf_tx_time: 'Length of DTMF tones when sent by hand.',
        menu_exit_time: 'Time before the menu closes by itself.',
        digital_monitor: 'Allow listening to digital channels that are not for you.',
        digital_monitor_cc: 'Monitor only matching color codes.',
        digital_monitor_id: 'Monitor only matching IDs.',
        monitor_slot_hold: 'Hold the time slot while monitoring.',
        last_caller: 'What the screen shows about the last caller.',
        group_call_hold: 'How long you can reply to a group call without changing channel.',
        person_call_hold: 'How long you can reply to a private call without changing channel.',
        analog_call_hold: 'How long you can reply to an analog call.',
        call_maintained: 'Keep the call open between transmissions.',
        filter_own_id: 'Ignore calls from your own ID.',
        digi_call_reset_tone: 'Tone played when a digital call resets.',
        ste_type: 'Method used to stop the squelch tail noise at the end of a transmission.',
        ste_no_signal: 'Behavior of the squelch tail eliminator when no signal is present.',
        ste_time: 'How long the squelch tail eliminator runs.',
        wake_head_period: 'Length of the wake up signal sent before a digital call.',
        vfo_scan_type: 'How VFO scanning continues after it finds a signal.',
        auto_repeater_a: 'Automatic repeater offset for channel A.',
        auto_repeater_b: 'Automatic repeater offset for channel B.',
        auto_repeater1_uhf: 'First UHF repeater offset.',
        auto_repeater1_vhf: 'First VHF repeater offset.',
        auto_repeater2_uhf: 'Second UHF repeater offset.',
        auto_repeater2_vhf: 'Second VHF repeater offset.',
        vfo_scan_start_uhf: 'Lowest UHF frequency of a VFO scan, in MHz.',
        vfo_scan_end_uhf: 'Highest UHF frequency of a VFO scan, in MHz.',
        vfo_scan_start_vhf: 'Lowest VHF frequency of a VFO scan, in MHz.',
        vfo_scan_end_vhf: 'Highest VHF frequency of a VFO scan, in MHz.',
        zone_a: 'Zone currently used on channel A.',
        zone_b: 'Zone currently used on channel B.',
        default_startup_ch: 'Start on a fixed channel instead of the last used one.',
        startup_zone_a: 'Zone channel A starts on.',
        startup_zone_b: 'Zone channel B starts on.',
        priority_zone_a: 'Zone scanned first.',

        /* scan lists */
        priority_ch_select: 'Which priority channels are checked while scanning.',
        priority_ch1: 'First priority channel, checked more often than the rest.',
        priority_ch2: 'Second priority channel, checked more often than the rest.',
        look_back_a: 'Time the scan looks back at channel A after a signal ends.',
        look_back_b: 'Time the scan looks back at channel B after a signal ends.',
        dropout_delay: 'How long the scan waits on a channel after the signal drops.',
        dwell_time: 'How long the scan stays on a channel that has a signal.',
        revert: 'Channel the radio transmits on while scanning.',

        /* encryption and talker alias */
        encryption_id: 'ID of this AES key. Must match the other radios.',
        send_talker_alias: 'Send your name with each digital call.',
        alias_display_priority: 'Where the radio takes the caller name from first.',
        alias_data_format: 'Character set used to send the talker alias.'
    };

    /* Per view overrides where the same field name means something different. */
    TEXT['dtmf.ptt_id'] = 'Send the PTT ID at the start, the end, or both, when PTT changes.';
    TEXT['five-tone.ptt_id'] = 'Number of the five-tone ID sent when PTT is pressed.';
    TEXT['five-tone.decode_response'] = 'What the radio does after it decodes a matching five-tone call.';
    TEXT['two-tone.decode_response'] = 'What the radio does after it decodes this two-tone call.';
    TEXT['optional-settings.call_alert'] = 'Tone played for an incoming call alert.';
    TEXT['hot-key.name'] = 'Name of the hot key slot.';
    TEXT['hot-key.text'] = 'Status message text.';
    TEXT['rx-group-list.name'] = 'Name of the receive group.';
    TEXT['zone.name'] = 'Zone name shown on the radio.';
    TEXT['scanlist.name'] = 'Scan list name shown on the radio.';
    TEXT['aprs.slot'] = 'Time slot used to send the beacon.';
    TEXT['aprs.call_type'] = 'Call type used to send the beacon.';
    TEXT['aprs.frequency'] = 'Analog frequency used to send APRS beacons, in MHz.';
    TEXT['aprs.ssid'] = 'SSID of your callsign, 0 to 15.';
    TEXT['fm.frequency'] = 'FM broadcast frequency in MHz.';


    /* Channel dialog fields, keyed by channel record path. Wording follows the AT-D868UV/D878UV Programming Guide, Step 7. */
    var CHANNEL = {
        rx_frequency: 'Receive frequency in MHz.',
        tx_frequency: 'Transmit frequency in MHz. For a repeater, the repeater input.',
        correct_frequency: 'Fine frequency correction for this channel, in Hz.',
        channel_type: 'Analog, Digital, A+D (analog with digital allowed) or D+A (digital with analog allowed). A+D and D+A are the mixed modes.',
        transmit_power: 'Transmit power level for this channel. The radio offers four levels, from Low to Turbo.',
        bandwidth: 'Transmit bandwidth. Wide is 25 kHz and Narrow is 12.5 kHz.',
        tx_permit: 'Condition that must be true before PTT will transmit. Same Color Code is typical for DMR repeaters.',
        scan_list: 'Scan list that scanning starts from on this channel.',
        aprs_report_type: 'Whether this channel sends APRS position reports, and over analog or digital.',
        analog_aprs_ptt_mode: 'When the analog APRS position is sent in relation to PTT.',
        digital_aprs_ptt_mode: 'When the digital APRS position is sent in relation to PTT.',
        digital_aprs_report_channel: 'Which of the digital APRS report channels (set in the APRS view) this channel reports on.',
        exclude_from_roaming: 'Keeps this channel out of GPS roaming, so the radio never switches to or from it automatically.',
        dmr_mode: 'DMR operating mode of the channel, such as repeater or simplex.',
        analog_aprs_report_freq: 'Analog APRS transmit frequency used by this channel, chosen from the analog APRS frequency list.',
        ptt_prohibit: 'Receive only. PTT will not transmit on this channel (TX Prohibit).',
        talk_around: 'Transmit on the receive frequency, bypassing the repeater, for direct radio to radio contact.',
        aprs_rx: 'Lets this channel receive APRS reports.',
        work_alone: 'Lone worker safety. The radio raises an emergency call if you do not respond within the Work Alone time set in Alarm Settings.',
        data_ack_disable: 'Stops the radio sending data acknowledgements on this channel.',
        auto_scan: 'Starts scanning automatically when this channel is selected.',
        ana_aprs_mute: 'Mutes the speaker while analog APRS data is received.',
        reverse: 'Swaps the receive and transmit frequencies, to listen on a repeater input.',
        'digital.contact': 'Talkgroup or contact called when you press PTT on this channel.',
        'digital.radio_id': 'Which of your radio IDs this channel transmits with.',
        'digital.rx_color_code': 'DMR color code the channel accepts on receive. It must match the repeater.',
        'digital.tx_color_code': 'DMR color code the channel sends on transmit. It must match the repeater.',
        'digital.slot': 'DMR time slot, 1 or 2, used by this channel.',
        'digital.receive_group_list': 'Extra talkgroups to hear on this channel. None hears only the transmit talkgroup.',
        'digital.digital_encryption': 'Basic encryption key used on this channel. Off disables it. Not for use on US amateur bands.',
        'digital.extend_encryption': 'Type of extended encryption on this channel: Off, Basic, ARC4 or AES.',
        'digital.arc4_encryption_code': 'ARC4 key used when extended encryption is ARC4.',
        'digital.aes_digital_encryption': 'AES key used when extended encryption is AES.',
        'digital.multiple_key': 'Allows the radio to try several encryption keys when receiving.',
        'digital.random_key': 'Uses a random encryption key for each transmission.',
        'digital.sms_forbid': 'Blocks sending and receiving SMS on this channel.',
        'digital.send_talker_alias': 'Sends your talker alias with each transmission so other radios can show who you are.',
        'digital.call_confirmation': 'The receiving radio must reply before a private call is accepted.',
        'digital.ranging': 'Lets two radios measure the distance between them using GPS.',
        'digital.slot_suit': 'Simplex TDMA. Uses both slots for direct radio to radio contact without a repeater.',
        'digital.sms_confirmation': 'Asks the other radio to confirm that it received an SMS.',
        'analog.ctcss_dcs_decode': 'Tone the radio needs to hear before opening the squelch. Off, CTCSS or DCS with a tone or code.',
        'analog.ctcss_dcs_encode': 'Tone the radio sends with each transmission. Off, CTCSS or DCS with a tone or code.',
        'analog.squelch_mode': 'How squelch opens. Carrier opens on any signal. Tone modes also need a matching CTCSS or DCS.',
        'analog.optional_signal': 'Extra signalling sent on this channel: Off, DTMF, 2Tone or 5Tone.',
        'analog.dtmf_id': 'DTMF ID used when Optional Signal is DTMF.',
        'analog.two_tone_id': '2Tone ID used when Optional Signal is 2Tone.',
        'analog.five_tone_id': '5Tone ID used when Optional Signal is 5Tone.',
        'analog.ptt_id': 'Sends the signalling ID at the start of transmit, at the end, or both. Off sends none.',
        'analog.two_tone_decode': 'Two-tone decode setting for this channel.',
        'analog.custom_ctcss.r5tone_bot': 'Five-tone ID sent at the beginning of transmit (BOT).',
        'analog.custom_ctcss.r5tone_eot': 'Five-tone ID sent at the end of transmit (EOT).'
    };

    /** Tooltip text for a channel dialog field path, or ''. */
    function describeChannel(path) { return CHANNEL[path] || ''; }

    /* Optional settings added from the Programming Guide step 8. */
    TEXT['optional-settings.call_tone'] = 'Talk permit tone. Off, or a beep when the channel is free to transmit on: Digital, Analog, or both.';
    TEXT['optional-settings.call_display_mode'] = 'Shows the caller by Name or by Call Sign as the main display.';
    TEXT['optional-settings.call_sign_color'] = 'Color used to draw the caller call sign on the screen.';
    TEXT['optional-settings.show_current_contact'] = 'Shows the current contact (talkgroup) on the main screen.';
    TEXT['optional-settings.show_last_heard'] = 'Shows the name of the last heard station while you transmit.';
    TEXT['optional-settings.keep_last_caller'] = 'Keeps the last caller name on screen when you switch channel.';
    TEXT['optional-settings.key_tone_level'] = 'Key tone volume. Adjustable follows the volume knob.';
    TEXT['optional-settings.knob_lock'] = 'Locks the knobs when the radio is locked.';
    TEXT['optional-settings.keyboard_lock'] = 'Locks the keypad when the radio is locked.';
    TEXT['optional-settings.side_key_lock'] = 'Locks the side keys (PF1 to P2) when the radio is locked.';
    TEXT['optional-settings.profession_lock'] = 'Forces the lock to hold when all other locks are on, so it cannot be undone by a key press.';
    TEXT['optional-settings.ranging_interval'] = 'How often the radio checks the received GPS position, 5 to 255 seconds.';
    TEXT['optional-settings.ranging_display'] = 'Unit used to show the distance to the caller: Meters or Feet.';
    TEXT['optional-settings.gps_template'] = 'Adds the GPS information message (usually your callsign) to the GPS data the radio sends.';
    TEXT['optional-settings.record_delay'] = 'Ignores recordings shorter than this, so short transmissions are not saved. 0 to 5 seconds.';
    TEXT['optional-settings.sms_format'] = 'Format used for SMS messages. Motorola (M) or Hytera (H) must match the other radios.';
    TEXT['optional-settings.startup_channel_a'] = 'Channel in Startup zone A that the radio starts on, or VFO.';
    TEXT['optional-settings.startup_channel_b'] = 'Channel in Startup zone B that the radio starts on, or VFO.';
    TEXT['optional-settings.priority_zone_b'] = 'Zone that is the priority zone for channel B. Off for none.';

    var KEY_ACTIONS = {
        pf1: 'PF1', pf2: 'PF2', pf3: 'PF3', p1: 'P1', p2: 'P2'
    };
    Object.keys(KEY_ACTIONS).forEach(function (k) {
        TEXT[k + '_short'] = 'Action started by a short press of the ' + KEY_ACTIONS[k] + ' key.';
        TEXT[k + '_long'] = 'Action started by a long press of the ' + KEY_ACTIONS[k] + ' key.';
    });

    /** Returns the tooltip text for a field, or '' when there is none. Adds units and range from the schema. */
    function describe(viewName, def, plain) {
        var base = TEXT[viewName + '.' + def.path] || TEXT[def.path];
        if (!base) return '';
        if (plain) return base;
        var extra = [];
        var unit = /_ms$/.test(def.path) ? 'ms' : /_s$/.test(def.path) ? 's' : /_ft$/.test(def.path) ? 'ft' : /_mhz$/.test(def.path) ? 'MHz' : '';
        if (unit) extra.push('Unit: ' + unit + '.');
        if (def.min != null && def.max != null) extra.push('Valid range: ' + def.min + ' to ' + def.max + '.');
        if (def.kind === 'intor' && def.word) extra.push('"' + def.word + '" is also allowed.');
        if (def.kind === 'intnull') extra.push('Leave empty for none.');
        if (def.maxLen && def.kind === 'text' && !def.readOnly && def.maxLen < 64 && !unit) extra.push('Up to ' + def.maxLen + ' characters.');
        return extra.length ? base + ' ' + extra.join(' ') : base;
    }

    var api = { TEXT: TEXT, CHANNEL: CHANNEL, describe: describe, describeChannel: describeChannel };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.tooltips = api;
})(typeof window !== 'undefined' ? window : globalThis);
