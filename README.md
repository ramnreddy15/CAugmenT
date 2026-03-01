<div align="center">
  <img src="./app/cat.png" alt="Caterpillar Logo" width="250"/>
  <h1>CAugmenT: Omni Inspect</h1>
  <p><strong>Multimodal AI for Equipment Inspection, Operator Coaching, and Aftermarket Integration</strong></p>
  <p><em>HackIL 2026 Caterpillar Challenge | Raghav Tirumale, Ram Reddy, Neil Deo, Ved Vyas</em></p>
</div>

---

## The Problem

Caterpillar's field inspection process depends on experienced mechanics who can recognize subtle wear patterns during a walkaround. Three converging pressures make this unsustainable:

1. **The skills gap is accelerating.** Master mechanics with decades of experience are retiring. The operators replacing them lack the tacit knowledge to catch a slightly bent linkage or a faint hydraulic hiss before it becomes a catastrophic failure. There is no way to transfer 30 years of pattern recognition through a training manual.

2. **Aftermarket revenue requires conversion, not just detection.** Caterpillar's $28B services target depends on doubling aftermarket parts, maintenance, and digital subscription revenue. Today, when an operator notices damage, the path from "I see a broken part" to "I ordered the replacement" involves multiple phone calls, manual catalog lookups, and dealer coordination. Every hour of friction is lost revenue.

3. **Unplanned downtime costs millions per hour.** Mining and construction customers cannot tolerate reactive maintenance. A single undetected engine fault or structural failure can halt an entire site. Paper checklists and static PDF forms do not catch the problems that experienced mechanics would have spotted.

---

## The Solution

CAugmenT replaces the paper checklist with an AI agent that sees what the camera sees, hears what the operator says, and listens to the engine. It performs the inspection, coaches the operator, identifies the parts, and produces the paperwork.

### What makes CAugmenT different from everything else on the market

**Cat Inspect native workflow and PDF output.**
The app mirrors the Cat Inspect experience. Operators select from 24 machine families, run a checklist driven inspection, and the report screen ends with a "SUBMIT TO CAT INSPECT" button. The `/final-checklist` endpoint generates a filled PDF that matches the Cat Inspect form layout: every item coded to Cat standards (PASS / FAIL / UNKNOWN) with numeric scores, observed evidence, recommended actions, and inspector notes. No other product generates Cat format compliance documents from AI inference.

**Three AI modalities fused in a single walkaround.**
Existing players operate in one modality at a time. Uptake ingests sensor telemetry from connected assets but does not process images or operator speech. Augmentir digitizes work instructions with generative AI but does not perform live visual adjudication of component condition. Makula offers CMMS and field service portals but has no on device inspection workflow. Cat AI Assistant answers questions from manuals and fleet data on web properties but does not run live camera inspection or acoustic analysis. CAugmenT runs all three (vision, speech, acoustics) simultaneously.

**Direct aftermarket conversion in one tap.**
When the parts picker identifies a damaged component, it returns the exact Cat part number, catalog description, and a direct dealer URL. The operator taps "Open Part Link" and the order process begins. This closes the loop between fault detection and procurement without leaving the app.

**Offline capable local state.**
The Zustand store on the device maintains the full inspection state locally. Checklist prompts are cached after first generation. The persistent checklist JSON accumulates findings across frames without requiring constant connectivity. The app continues to function and store observations even when the backend connection is intermittent.

---

## How It Works

### Multimodal Inspection

The operator narrates their walkaround while the camera captures frames. On each capture:

1. The client splices the current audio segment (48 kHz, 16 bit linear PCM) so the backend receives exactly the narration that corresponds to that frame.
2. Faster Whisper transcribes the audio. A lightweight pass/fail CNN provides a statistical hint.
3. GPT 4o Vision evaluates the frame, transcript, CNN hint, and a dynamically generated checklist extracted from the equipment's own PDF manual.
4. The result is structured JSON: status, severity score, checklist code, detailed reasoning, and inspector directions.
5. If a critical safety issue is found, the app pauses narration recording, speaks lockout/tagout instructions aloud via text to speech, and resumes recording when done.
6. On completion, the session compiles into an executive summary with full analytics (total items, pass/fail/unknown counts, updated/pending counts) and a filled Cat Inspect PDF.

### Visual Parts Picker

1. The operator photographs the damaged part.
2. GPT 4o mini extracts a physical characteristic profile: geometry, material, color, condition, interface type, subsystem context.
3. The profile queries a vector store built from `cat_parts_characteristics.jsonl`. Up to 240 candidates are retrieved.
4. An LLM ranker selects the top matches and returns them with similarity scores, fitment rationale, and direct dealer URLs.

### Acoustic Engine Analyzer

1. The operator records a WAV clip of the running engine.
2. The backend segments the audio into overlapping windows and embeds each window using CLAP (Contrastive Language Audio Pretraining).
3. Euclidean distance is computed against a baseline tensor representing healthy engine operation.
4. Anomalous windows are flagged with semantic descriptions (e.g. "deep metallic knocking sound").

---

## Competitive Landscape

| Category | Examples | What they do | What they lack |
|---|---|---|---|
| Fleet telematics | Uptake, Cat VisionLink | Ingest sensor telemetry, apply predictive analytics, schedule maintenance | No image, speech, or acoustic processing from a phone. Require proprietary hardware. |
| Connected worker platforms | Augmentir, Makula | Digitize work instructions, checklists, field service dispatch. AI copilots for procedure generation. | No live visual adjudication, no narration transcription, no Cat Inspect PDF output. |
| Cat AI Assistant | parts.cat.com, Cat Central, VisionLink | Answer questions from manuals, parts catalogs, fleet data. Planned future in cab deployment. | No live camera inspection, no acoustic analysis, no automatic PDF report generation. |

CAugmenT occupies the gap between all three categories: an on device, multimodal inspection agent that produces Cat native compliance output and directly drives aftermarket procurement from the field.

---

## Business Impact

| Metric | How CAugmenT delivers |
|---|---|
| **Inspection time** | Eliminates paper forms and manual data entry. The operator narrates; the AI writes the report. |
| **Aftermarket revenue** | Every detected fault maps to a specific Cat part number with a dealer link. One tap to order. |
| **Safety incidents** | Real time spoken coaching delivers lockout/tagout procedures the moment a critical fault is detected. |
| **Workforce scalability** | A junior operator with CAugmenT performs at the diagnostic level of an experienced mechanic. The app encodes the expertise that is retiring with the workforce. |
| **Compliance burden** | Cat Inspect compatible PDFs are generated automatically. No manual form filling. |

---

## Technical Architecture

### Mobile Client (React Native / Expo)

Built for industrial field conditions:
- **Cat Inspect UI pattern:** Machine family selection, checklist driven inspection flow, report screen with analytics dashboard and "SUBMIT TO CAT INSPECT" action.
- **Touch targets:** Minimum 54pt for gloved operation. Haptic feedback on all interactions.
- **Camera:** Pinch to zoom and tap to focus via gesture handler. Focus ring overlay with 850ms auto reset.
- **Narration splicing:** Audio recorded continuously. On each frame capture, the current segment is stopped, its URI extracted, and a new recording immediately started.
- **TTS coaching:** When critical findings include safety instructions, the client switches audio mode, speaks the instructions, and resumes recording afterward.
- **Offline state:** Zustand store persists inspection state locally. Checklist prompts are cached. The persistent JSON accumulates findings without constant connectivity.
- **Machine support:** 24 families (16 standard, 8 application specific).

### Backend (Python / FastAPI)

| Endpoint | Purpose |
|---|---|
| `GET /health` | Server liveness |
| `PUT /generate_checklist` | Parse equipment PDF manual, extract checklist items, build LLM evaluation prompt |
| `PUT /image` | Evaluate frame + transcript + CNN hint against checklist context |
| `PUT /part-pick` | Profile image physically, search vector catalog, rank matches |
| `PUT /engine` | CLAP windowed embedding extraction and baseline novelty scoring |
| `PUT /final-checklist` | Compile persistent state, generate executive summary and filled Cat Inspect PDF |

### Models

| Component | Role |
|---|---|
| Faster Whisper (CTranslate2) | Transcription of operator narration, configurable model size and compute type |
| GPT 4o Vision | Frame adjudication against dynamically generated checklist context |
| GPT 4o mini | Part profiling, checklist extraction from PDF manuals, LLM catalog ranking |
| Pass/Fail CNN | Lightweight binary classifier providing statistical hints to the vision model |
| CLAP (laion/clap) | Contrastive audio language embeddings for acoustic novelty detection |
| pdfmaker.py | Programmatic filling of Cat Inspect compatible safety PDF forms |

---

## Local Development

### Prerequisites

* Node.js 18 or newer
* Python 3.10 or newer (backend)
* Expo Go on iOS or Android

### Quick Start

```bash
npm install
chmod +x scripts/download-fonts.sh && ./scripts/download-fonts.sh
npm start
```

Scan the QR code with Expo Go. Ensure the backend is running for AI workflows to function.

### Backend

```bash
python gptagent.py --host 0.0.0.0 --port 8081
```

See `app/GPTAGENT_API_REFERENCE.md` for the complete endpoint specification.