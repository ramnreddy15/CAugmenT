<div align="center">
  <img src="./app/cat.png" alt="Caterpillar Logo" width="250"/>
  <h1>CAugmenT: Omni Inspect</h1>
  <p><strong>Multimodal AI for Equipment Inspection, Operator Guidance, and Aftermarket Integration</strong></p>
  <p><em>HackIL 2026 Caterpillar Challenge | Raghav Tirumale, Ram Reddy, Neil Deo, Ved Vyas</em></p>
</div>

---

## Critical Highlights

- **Offline-First On-Device Architecture:** We built a local agent (`agent_local.py`) running Moondream, Ollama (`lfm2.5-thinking`), and Faster-Whisper. Combined with our app's robust local state persistence, inspections continue flawlessly even in zero-connectivity environments.
- **Production-Ready Mobile Client:** A fully functioning React Native app for iOS/Android. Live camera, narration splicing, acoustic capture, and automated AI adjudication are fully integrated end-to-end.
- **Multimodal Depth:** Beyond vision, we fuse *acoustics* and *speech*. A trained `ConstructionExpert` model supplements foundation model reasoning, and contrastive audio embeddings detect engine anomalies.

<div align="center">
  <img src="./img/inspection_camera_screen.jpg" alt="Inspection Camera View" width="260"/>
  &nbsp;&nbsp;
  <img src="./img/inspection_status_screen.jpg" alt="Inspection Status Feed" width="260"/>
  &nbsp;&nbsp;
  <img src="./img/inspection_part_screen.jpg" alt="Inspection Findings" width="260"/>
  <br>
  <em>Left to right: Live camera capture with AI feed, real-time inspection status, and structured findings view.</em>
</div>

---

## What is CAugmenT?

> CAugmenT is a working, deployable mobile application that **sees** what the camera sees, **hears** what the operator says, and **listens** to the engine. It converts these signals into compliant Cat Inspect reports, proactive replacement part recommendations, and direct aftermarket ordering actions.

---

## Engineering Reality: Answering the Hard Questions

We know the realities of a Caterpillar job site. We built an architecture that respects the physics, network constraints, and conditions of remote deployment. 

<details open>
<summary><strong>1. How is it "Offline-First" if you use GPT-4o?</strong></summary>

<br>
We don't rely on cloud models in a tunnel. Our repository includes a fully local inference node (<code>agent_local.py</code>) designed for ruggedized edge hardware (e.g., Toughbook in a service truck). We use a local <strong>Moondream Station</strong> for vision, <strong>Ollama</strong> for adjudication, and <strong>Faster-Whisper (CTranslate2)</strong> running in local <code>int8</code> mode for fast transcription. Even if the edge node disconnects, our mobile client uses a local <strong>Zustand store</strong> to cache state. The operator captures frames and splices audio completely on-device, and the app syncs the moment connectivity returns.
</details>

<details open>
<summary><strong>2. How does Acoustic Analysis work over deafening background noise?</strong></summary>

<br>
We don't compress audio. We lock recording to <strong>48kHz, 16-bit LINEAR PCM</strong>, avoiding lossy MP3 compression that destroys key frequency bands. We window the signal and embed it with CLAP, comparing it against a <em>machine-specific tensor</em> (e.g., <code>baseline_3066t.npz</code> for a specific idling engine). Because the contrastive embedding maps semantic acoustic space, steady-state ambient noise (like rock crushers) is normalized out against the healthy baseline, isolating the novelty of an internal engine knock.
</details>

<details open>
<summary><strong>3. How does the Parts Picker avoid blind guessing against millions of SKUs?</strong></summary>

<br>
We don't do blind similarity searches. The app knows the exact <strong>Machine Family</strong> from the inspection setup state. When an image is captured, GPT-4o-mini extracts a structured physical profile: geometry, material, interface type, and crucially, <em>subsystem context</em>. This massively constrains the search space. We run vector search against <code>cat_parts_characteristics.jsonl</code> to grab the top candidates, then an LLM ranker strictly evaluates fitment to return the top 3 high-confidence matches.
</details>

<details open>
<summary><strong>4. How do you prevent operators from poisoning the "Data Moat"?</strong></summary>

<br>
Operators won't blindly click "Accept All" because CAugmenT forces active engagement. If a 'Critical' severity failure is detected, the app pauses audio recording, triggers a haptic warning, and uses Text-to-Speech to <strong>physically speak the lockout/tagout procedure</strong> into their headset. Furthermore, our <code>ConstructionExpert</code> retraining pipeline explicitly mandates that operator-labeled data is only promoted to production if it improves the F1 score and localization precision on a <em>held-out, master-mechanic-reviewed validation set</em>.
</details>

<details open>
<summary><strong>5. Will this app melt a 4-year-old Android device in the Texas heat?</strong></summary>

<br>
No. We use a strictly <strong>event-driven</strong> architecture. We don't run continuous 60fps video inference on the device. We only pull a high-res still frame when the operator taps to capture. Audio is continuously recorded, but on capture, it splices the exact segment for that frame and restarts. The phone acts as a lightweight capture terminal, offloading the heavy thermal processing to the edge node or cloud.
</details>

---

## The Workflows

### 1. Multimodal Inspection 
The operator narrates while capturing frames. The client splices audio so each frame pairs exactly with its narration segment. The backend transcribes, computes a pass/fail statistical hint via a lightweight CNN, and evaluates the frame/transcript against machine-specific checklist context. If a safety issue is detected, the app pauses and speaks lockout/tagout guidance. The final session compiles into a **Cat Inspect-compatible PDF**.

<div align="center">
  <img src="./img/hydraulic_hose_failure.png" alt="Hydraulic Hose Failure Detection" width="700"/>
  <br>
  <em>Example: AI-adjudicated hydraulic hose failure with structured PASS/FAIL output and recommended action.</em>
</div>

### 2. Visual Parts Picker
The operator captures a damaged component. A physical profile (geometry, material, color, condition, interface type) is extracted. This queries a vector store of Caterpillar parts, retrieving up to 240 candidates. An LLM ranker surfaces the top matches with fitment rationale and direct dealer links -- moving from detection to ordering in one tap.

<div align="center">
  <img src="./img/part_picker_screen.jpg" alt="Visual Parts Picker" width="300"/>
  <br>
  <em>Parts Picker: Capture a damaged component and receive ranked Cat part matches with dealer links.</em>
</div>

### 3. Acoustic Engine Analysis
The operator records a high-fidelity WAV clip of a running engine. The backend windows the signal, embeds it with CLAP, and calculates Euclidean distance against a healthy baseline tensor. Anomalies (e.g., metallic knocking) are flagged with semantic text prompts, catching degradation that visual inspections miss.

<div align="center">
  <img src="./img/engine_analyzer_screen.jpg" alt="Engine Acoustic Analyzer" width="300"/>
  <br>
  <em>Engine Analyzer: Record engine audio and receive CLAP-based anomaly detection results.</em>
</div>

---

## Business Outcomes

| Metric | How CAugmenT Delivers |
|---|---|
| **Inspection Time** | Removes manual paperwork; produces Cat Inspect-compatible PDFs automatically. |
| **Aftermarket Revenue** | Turns detected faults into direct part procurement links, supporting Cat's $28B services target. |
| **Safety Incidents** | Real-time spoken guidance for lockout/tagout on critical findings. |
| **Workforce Scalability** | Encodes veteran mechanic expertise, raising the diagnostic quality of junior operators. |

---

## Architecture & Stack

### Client (React Native / Expo)
- **Industrial UX:** 54pt touch targets, haptic feedback, dark mode for high-glare environments.
- **Local State:** `Zustand` persists inspection findings. Network drops don't interrupt workflow.
- **Media Splicing:** `expo-av` efficiently splices high-fidelity audio chunks per frame.

### Backend (`gptagent.py` / Local Node `agent_local.py`)
- **Transcription:** `Faster Whisper` (CTranslate2) 
- **Vision/Reasoning:** `GPT-4o Vision` (Cloud) OR `Moondream` + `Ollama` (Edge)
- **Acoustic Inference:** `CLAP` (laion/clap) embeddings and novelty detection
- **Specialized Vision:** Custom `ConstructionExpert` transformer trained on construction imagery (channel/spatial attention stages)
- **Reporting:** Programmatic safety PDF form generation (`pdfmaker.py`)

---

## Quick Start

### Prerequisites
- Node.js 18+
- Python 3.10+
- Expo Go on iOS or Android

### Mobile App
```bash
npm install
chmod +x scripts/download-fonts.sh && ./scripts/download-fonts.sh
npm start
```
*Scan the QR code with Expo Go.*

### Backend Server (Cloud Model Integration)
```bash
python gptagent.py --host 0.0.0.0 --port 8081
```

### Local / Offline Agent (Edge Deployment)
```bash
python agent_local.py --host 0.0.0.0 --port 8080 --ollama-model lfm2.5-thinking
```

*For detailed endpoint documentation, refer to `app/GPTAGENT_API_REFERENCE.md`.*

---
*Built for the HackIL 2026 Caterpillar Challenge.*