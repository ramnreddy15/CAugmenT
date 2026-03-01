# CAugmenT Mobile Application

React Native / Expo frontend for the CAugmenT inspection platform.

---

## Overview

This application provides three AI-driven workflows for field operators:

1. **Inspection** -- Select a machine family, generate an equipment-specific checklist, and run a multimodal walkaround with live camera capture, voice narration, and real-time AI adjudication.
2. **Part Picker** -- Photograph a damaged component and receive ranked CAT part number matches with a direct order link.
3. **Engine Analyzer** -- Record a WAV engine clip and receive an acoustic novelty assessment against a healthy baseline.

All AI processing is performed by the backend (`gptagent.py`). The mobile app handles sensor capture, state management, and result presentation.

---

## Screen Flow

```
Home (index.tsx)
  |
  |-- Inspection Setup (inspection-setup.tsx)
  |       |-- checklist generation via /generate_checklist
  |       |-- machine family selection (24 families)
  |       v
  |   Inspection (inspection.tsx)
  |       |-- camera + narration capture
  |       |-- per-frame analysis via /image
  |       |-- TTS coaching on critical findings
  |       v
  |   Report (report.tsx)
  |       |-- status banner, analytics grid
  |       |-- per-item findings with editable severity/score
  |       |-- inspector notes from /final-checklist
  |
  |-- Part Picker (parts-picker.tsx)
  |       |-- image capture via expo-image-picker
  |       |-- part matching via /part-pick
  |       |-- top-k results with similarity scores
  |
  |-- Engine Analyzer (engine-diagnoser.tsx)
          |-- WAV recording via expo-av
          |-- acoustic analysis via /engine
          |-- novelty verdict display
```

---

## Key Dependencies

| Package | Purpose |
|---|---|
| `expo-camera` | Frame capture with gesture controls |
| `expo-av` | Audio recording (narration + engine clips) |
| `expo-speech` | Text-to-speech for inspector coaching |
| `expo-haptics` | Haptic feedback on actions and alerts |
| `expo-image-picker` | Camera capture for parts picker |
| `zustand` | Reactive state management |
| `expo-router` | File-based navigation |
| `react-native-gesture-handler` | Pinch-to-zoom, tap-to-focus |
| `react-native-reanimated` | Entry animations |

---

## State Management

The `inspectionStore` (Zustand) maintains:

- `activeMachine` -- the selected machine family for the current session.
- `feed` -- a chronological log of system and operator messages displayed in the AI feed panel.
- `latestReport` -- the aggregated inspection report including all anomalies, overall status/score, and the final checklist snapshot.

Anomalies are deduplicated by checklist item name. The overall health score is computed as the mean of all scored items, with an automatic FAIL if any item is classified as Critical or the mean drops below 60.

---

## Theme

The UI uses a high-contrast light theme designed for outdoor field use:

- Background: `#FBFAF9` (warm neutral)
- Accent: `#FFC400` (Cat Yellow)
- Text: `#212121` / `#5E5E5E` / `#8C8C8C` (three-tier hierarchy)

Both light and dark scheme mappings resolve to the same palette to ensure consistent appearance regardless of device settings.

---

## Setup

See `SETUP.md` for detailed installation instructions or use the quick start below:

```bash
npm install
chmod +x scripts/download-fonts.sh && ./scripts/download-fonts.sh
npm start
```

Scan the QR code with Expo Go. Ensure the backend is running for AI workflows to function.
