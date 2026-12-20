# OpenCodeplug file format

Files saved with **File > Save to File** are UTF-8 JSON. Use the extension `.opencodeplug.json`.

```json
{
  "format": "opencodeplug",
  "version": 1,
  "savedAt": "2026-12-20T10:00:00.000Z",
  "savedBy": "OpenCodeplug",
  "codeplug": { "metadata": {}, "common_settings": {}, "digital": {}, "analog": {}, "other": {} }
}
```

| Field | Meaning |
|-------|---------|
| `format` | Always `"opencodeplug"`. Files with any other value are rejected. |
| `version` | Integer, starting at 1. Raised only when the layout of the wrapper or codeplug changes in a way old readers cannot handle. |
| `savedAt` | ISO 8601 time of the save. Informational. |
| `savedBy` | Name of the writing program. Informational. |
| `codeplug` | The codeplug as held by the app. Layout matches `tests/fixtures/sample-codeplug.json`. |

## Reading rules

- A file with a `version` higher than the app supports is rejected with a message, never partly loaded.
- A file with no `format` field that has `common_settings` or `metadata` is read as a plain codeplug (treated as version 0). This is what older builds saved with Download Codeplug.
- Unknown extra fields in the wrapper are ignored. Fields inside `codeplug` are kept as they are, so a load and save does not lose data.

## Changing the format

1. Bump `FORMAT_VERSION` in `frontend/js/codeplug-file.js`.
2. Keep reading the older versions and add a test with a sample of each.
3. Update this page.

## Editing rules (Channels)

| Field | Rule |
|-------|------|
| `name` | At most 16 characters. |
| `rx_frequency`, `tx_frequency` | MHz with up to 5 decimals, from 18 to 1300. Stored with 5 decimals. |
| `transmit_power` | `Low`, `Mid`, `High` or `Turbo`. |

Invalid values are marked in the table and are not stored.

Writing a codeplug back to the radio is not part of this format work.

## Editing other views

Every view except Channels and Dashboard uses a generic editor driven by `frontend/js/view-schemas.js`. Each view lists its sections, the codeplug path of each section and the fields that can change. The Edit button on a view opens a form on a copy of the data. Save writes the copy into the open codeplug, Cancel drops it. Lists can gain rows (Add row), lose rows (Delete) and be re-ordered (up and down arrows) unless the schema marks them fixed, such as hot keys, FM channels and the APRS lists. Slot numbers are renumbered 1 to n after every add, delete or move, and Save then fixes the numbers that other lists use to refer to those rows (`frontend/js/reference-fixer.js`). A reference to a moved row follows it. A reference to a deleted row becomes empty, or is dropped from a list. The table of references lives in that file, so add a line there when a new list refers to another. Some lists have a row limit in the schema. Record numbers cannot be typed over. Edits are held in memory and reach disk only through File > Save to File. To make another field editable, add it to the schema and keep `tests/view-schemas.test.js` green.

## Channel rows

The Channels view can add a channel (a copy of the last one, named New Channel), move a channel up or down and delete a channel. Channel numbers are renumbered 1 to n after each change, and references to channels in zones, scan lists (members and priority channels), alarm emergency channels and the APRS report channels are repaired in the same step. The channel list edits like every other view (see below). The limit is 4000 channels.

## Edit, Save and Cancel everywhere

All edits follow one flow, implemented once in `frontend/js/edit-ui.js`:

- **Edit** (top of the view) opens an editing session on a copy of the data. Nothing else changes yet.
- A toolbar at the top of the page shows **Save**, **Cancel** and a status line (Unsaved changes, or N fields need fixing). Save is disabled until something changed and every field is valid.
- **Save** applies the copy to the open codeplug, repairs references, shows one toast and fires `cps:codeplug-edited`. Nothing reaches disk until File > Save to File.
- **Cancel** drops the copy and asks first when something changed. Leaving the view with unsaved edits asks too.

This holds for the generic view editor, the channel list (including add, move and delete) and the single channel dialog. New edit flows should use `editUi` for the toolbar, messages and leave guard.

## New codeplug

File > New Codeplug creates an empty codeplug without a radio. It has the same groups as a codeplug read from a radio (`metadata`, `common_settings`, `digital`, `analog`, `other`). Every list starts empty and every setting starts at the first valid value of its field. It is loaded through the same state and storage as a radio read, so every edit view, Save to File and Open File work on it. The model defaults to AT-D878UV. Hot keys, analog quick calls, FM channels and the APRS lists have a fixed number of slots, so they start empty and cannot be added to yet.
