# CAugmenT: Omni-Inspect

**Project EagleZero**

Multimodal AI for next-generation equipment inspection and aftermarket growth.

Built for the HackIL 2026 Caterpillar Challenge by Raghav Tirumale, Ram Reddy, Neil Deo, and Ved Vyas.

---

## Overview

CAugmenT fuses the capabilities of CAT Inspect and CAT AI Assistant into a single intelligent application. It replaces static PDF checklists with a voice-first, multimodal system that combines real-time computer vision, operator speech transcription, and acoustic anomaly detection. The result is an inspection tool that coaches operators in real time, catches degradation that paper forms cannot, and converts every detected anomaly into a direct aftermarket parts order.

The system addresses three business imperatives simultaneously:

- **The skills gap.** Experienced mechanics are retiring. CAugmenT encodes their expertise into an AI that guides junior operators through complex diagnostics via text-to-speech coaching.
- **Aftermarket revenue.** Every detected fault maps to a specific CAT part number through a vector catalog, surfacing a one-click order path to the dealer network.
- **Zero unplanned downtime.** Multimodal analysis (visual plus acoustic) catches internal wear weeks before a catastrophic failure occurs.

---

## Core Workflows

### 1. Multimodal Active Inspection

A hands-free vision and voice capture engine designed for gloved operators in bright sunlight.

The operator narrates their walkaround while the camera streams frames to the backend. Each frame is paired with the transcribed narration segment and evaluated by GPT-4o Vision against an equipment-specific checklist. Components are classified as PASS, MONITOR, or CRITICAL. When a severe safety issue is detected, the app interrupts with haptic feedback and speaks lockout/tagout instructions through the headset.

Key implementation details:

- Frames are captured via `expo-camera` with pinch-to-zoom and tap-to-focus gesture handling.
- Narration is recorded continuously using `expo-av` and spliced per frame so each AI evaluation receives the corresponding audio segment.
- The backend runs `faster-whisper` (CTranslate2) for transcription and a two-stage evaluation: a lightweight pass/fail CNN (`tiny_pass_fail_cnn.pth`) provides a statistical hint, then GPT-4o Vision renders the final adjudication against the transcript and checklist context.
- Checklists are generated dynamically from equipment PDF manuals via `/generate_checklist`, not hardcoded.
- Inspector notes, per-item evidence, and confidence scores persist across frames in `persistent_checklist_state.json`.
- At the end of the inspection, `/final-checklist` compiles the session into a filled safety PDF via `pdfmaker.py`.

### 2. Visual Parts Picker

A one-click service funnel that converts damage identification into a parts order.

The operator photographs a damaged component. The backend extracts a physical characteristic profile (geometry, material, color, condition, interface signatures) and queries the `cat_parts_all.jsonl` catalog. An LLM ranker selects the top matching CAT part numbers with fitment confidence. The app displays the best match with a direct link to order from the dealer.

Key implementation details:

- The `/part-pick` endpoint generates a structured profile from the image via GPT-4o-mini, then performs similarity search against a pre-built vectorstore (`cat_parts_store.json`) derived from `cat_parts_characteristics.jsonl`.
- An LLM full-catalog selector performs the final ranking, returning up to `catalog_top_k` candidates with similarity scores.
- The frontend displays part number, name, category, and a direct "Open Part Link" action.

### 3. Acoustic Engine Analyzer

Visual inspections cannot detect internal mechanical degradation. The engine analyzer addresses this gap.

The operator records a brief WAV clip of the running engine. The backend maps the audio into a latent embedding space using CLAP (Contrastive Language-Audio Pretraining) and calculates a novelty score against a baseline acoustic profile of healthy operation (`baseline_3066t.npz`). Windows that exceed the threshold trigger a predictive maintenance alert.

Key implementation details:

- Audio is recorded as 48 kHz, 16-bit linear PCM WAV on both iOS and Android.
- The `/engine` endpoint validates the RIFF/WAVE header, then runs windowed CLAP embedding extraction.
- Euclidean distance novelty scoring compares each window against the baseline tensor.
- CLAP text prompts (e.g., "diesel engine idling smoothly", "deep metallic knocking sound") provide semantic descriptions of the top anomalous windows.

---

## Architecture

### Frontend (React Native / Expo)

The mobile application is built with React Native and Expo Router, designed for field conditions:

- High-contrast light theme with a warm neutral background (`#FBFAF9`) and Cat Yellow (`#FFC400`) accent for primary actions.
- Minimum 54-point touch targets for gloved operation.
- `Zustand` drives reactive state management. The `inspectionStore` aggregates detected anomalies, computes a rolling health score, and maintains the real-time AI feed without blocking the UI thread.
- The AI feed panel (`AiFeedPanel`) displays a scrolling log of system and operator messages during inspection.
- 24 machine families (16 standard, 8 application-specific) are supported, each mapping to a backend `apiPart` identifier and manual hint.

Screen flow: Home -> Inspection Setup (machine selection + checklist generation) -> Inspection (camera + narration) -> Report (summary, analytics, inspector notes, per-item findings with editable severity and score).

### Backend (Python / FastAPI)

The AI microservice (`gptagent.py`) exposes a REST API on port 8081 with the following endpoints:

| Endpoint | Method | Purpose |
|---|---|---|
| `/health` | GET | Liveness check |
| `/generate_checklist` | PUT | Parse equipment PDF manual, extract checklist items, generate LLM prompt |
| `/image` | PUT | Multimodal frame evaluation (vision + transcription + expert CNN hint) |
| `/part-pick` | PUT | Visual part identification against the CAT catalog vectorstore |
| `/engine` | PUT | CLAP-based acoustic novelty detection against baseline tensor |
| `/final-checklist` | PUT | Compile persistent checklist state and generate filled safety PDF |

Models and libraries used:

| Component | Model / Library | Role |
|---|---|---|
| Speech-to-text | faster-whisper (CTranslate2) | Transcribe operator narration per frame |
| Vision adjudication | GPT-4o / GPT-4o-mini | Evaluate frames against checklist context |
| Edge fallback | Custom CNN (`tiny_pass_fail_cnn.pth`) | Pass/fail statistical hint for LLM |
| Acoustic embedding | CLAP (laion/clap) | Map engine audio to latent space |
| Novelty scoring | NumPy / SciPy | Euclidean distance against baseline tensor |
| Part profiling | GPT-4o-mini | Extract physical signatures from part images |
| Vector retrieval | Local vectorstore (JSON) | Similarity search over catalog characteristics |
| PDF generation | `pdfmaker.py` | Fill legacy safety PDF forms programmatically |

---

## Data Flow

```
Operator (camera + microphone)
        |
        v
React Native App (Zustand state, expo-camera, expo-av)
        |
        |--- frame + audio segment ---> /image
        |                                   |
        |                                   |--- faster-whisper --> transcript
        |                                   |--- CNN expert --> pass/fail hint
        |                                   |--- GPT-4o Vision --> structured anomaly JSON
        |                                   |
        |                                   v
        |                            persistent_checklist_state.json
        |
        |--- part photo ------------> /part-pick
        |                                   |
        |                                   |--- GPT-4o-mini --> physical profile
        |                                   |--- vectorstore --> candidate parts
        |                                   |--- LLM ranker --> top-k matches
        |
        |--- engine WAV clip -------> /engine
        |                                   |
        |                                   |--- CLAP --> embedding per window
        |                                   |--- baseline tensor --> novelty score
        |
        |--- finish inspection -----> /final-checklist
                                            |
                                            |--- compile state --> executive summary
                                            |--- pdfmaker.py --> filled safety PDF
```

---

## Local Development

### Prerequisites

- Node.js 18+
- Python 3.10+ (for the backend)
- Expo Go on iOS or Android

### Quick Start

```bash
# Install frontend dependencies
npm install

# Download Inter fonts (recommended)
chmod +x scripts/download-fonts.sh
./scripts/download-fonts.sh

# Start the Expo development server
npm start
```

Scan the QR code with Expo Go on your device. Ensure the backend (`gptagent.py`) is running and reachable for the AI workflows to function.

### Backend

```bash
# Start the FastAPI agent (default port 8081)
python gptagent.py --host 0.0.0.0 --port 8081
```

See `app/GPTAGENT_API_REFERENCE.md` for the complete endpoint specification.

---

## Impact

- Reduces inspection time by eliminating paper forms and manual data entry.
- Increases aftermarket parts revenue by removing friction between damage identification and procurement.
- Lowers safety incidents through real-time procedural coaching and lockout instruction delivery.
- Creates a data flywheel: every recorded anomaly and annotated image feeds back into refining edge models and baseline acoustic profiles, enabling fleet-wide contagion alerts across sister machines.
