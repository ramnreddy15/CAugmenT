<div align="center">
  <img src="./eaglezero_logo.png" alt="EagleZero Logo" width="250"/>
  <h1>CAugmenT: Omni Inspect</h1>
  <p><strong>Multimodal AI for Equipment Inspection and Diagnostics</strong></p>
  <p><em>Created for the HackIL 2026 Caterpillar Challenge by Raghav Tirumale, Ram Reddy, Neil Deo, and Ved Vyas</em></p>
</div>

---

## 1. Overview

CAugmenT is a multimodal mobile application and AI backend designed to automate and augment heavy equipment inspection. The system replaces static compliance checklists with an interactive React Native client that captures continuous video, operator speech, and engine acoustics. 

A Python backend processes these streams using Faster Whisper for transcription, GPT 4o Vision for visual assessment, and CLAP embeddings for acoustic anomaly detection. This architecture provides real time operational coaching, visual part retrieval from a vector catalog, and structural analysis of machinery health.

---

## 2. Core Workflows

The system accelerates operations through three primary processing pipelines:

### Multimodal Active Inspection
An automated vision and voice capture engine built for industrial environments.
- **Voice Guided Input:** Operators narrate their walkaround observations. The application splices the audio and captures key frames automatically.
- **Live Adjudication:** The backend evaluates frames and audio segments to classify components aligned with safety standards.
- **Automated Coaching:** If a severe safety issue is detected, the application interrupts with auditory alarms and dictates immediate safety procedures to the operator.

### Visual Parts Picker
A part identification pipeline that translates raw images into specific catalog items.
- When an operator photographs a broken component, the application extracts its physical signature including geometry and material characteristics.
- It queries a vector catalog and employs a ranking algorithm to return exact part numbers with fitment certainty.
- The interface provides a direct procurement link to streamline logistics.

### Acoustic Engine Analyzer
An audio triage system to diagnose internal engine wear.
- The application records brief audio clips of the operating equipment.
- The backend maps the audio to a latent space using Contrastive Language Audio Pretraining models.
- The system calculates the distance against a baseline acoustic profile to detect internal anomalies before catastrophic failure occurs.

---

## 3. System Architecture

The platform uses a distributed architecture consisting of a mobile edge application and a Python microservice.

### Edge Client (React Native)
Designed for the physical constraints of industrial sites:
- **Environment UI:** High contrast dark background for glare reduction and large touch targets for gloved fingers.
- **Sensor Array:** Accesses the device camera for frame extraction and the microphone for continuous audio recording.
- **State Management:** A Zustand store drives the synchronous state updates without blocking the main rendering thread.

### Backend Microservice (FastAPI)
A comprehensive REST API utilizing foundation models and specialized edge networks:

1. **Dynamic Context Generation (`/generate_checklist`):** 
   Parses equipment specific PDF manuals to extract protocol requirements and build evaluation context.
2. **Multimodal Fusion Engine (`/image`):** 
   Fuses visual frames with transcribed narration. It utilizes a two stage evaluation with a lightweight CNN for statistical hints and GPT 4o Vision for structural assessment.
3. **Acoustic Novelty Detection (`/engine`):** 
   Calculates the novelty score of audio files against a pretrained tensor profile of healthy idling equipment.
4. **Vectorized Part Retrieval (`/part-pick`):** 
   Generates a physical characteristic profile and performs similarity searches against a local vector store.
5. **Automated Compliance (`/final-checklist`):** 
   Synthesizes the session into a persistent state and programmatically fills legacy safety PDFs to satisfy reporting requirements.

---

## 4. Local Development

### Prerequisites

* Node.js 18 or newer
* Python 3.10 or newer
* Expo Go on mobile device

### Quick Start

```bash
# Install frontend dependencies
npm install

# Download recommended fonts
chmod +x scripts/download-fonts.sh
./scripts/download-fonts.sh

# Start the Expo development server
npm start
```

Scan the QR code with Expo Go on your device. Ensure the backend script is running and reachable for the AI workflows to function.

### Backend Initialization

```bash
# Start the FastAPI agent on the default port
python gptagent.py --host 0.0.0.0 --port 8081
```

See the API reference documentation for the complete endpoint specification.

---

## 5. Technical Impact

* **Automated Data Entry:** Reduces inspection time by eliminating manual paper forms.
* **Streamlined Procurement:** Removes friction between damage identification and part ordering.
* **Proactive Safety:** Reduces incidents through real time procedural coaching.
* **Diagnostic Precision:** Fuses sight, sound, and speech to establish a comprehensive profile of machine health.