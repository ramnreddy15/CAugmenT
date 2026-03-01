<div align="center">
  <img src="./eaglezero_logo.png" alt="EagleZero Logo" width="250"/>
  <h1>Cat Omni-Inspect (Project EagleZero)</h1>
  <p><strong>Transforming routine visual inspections into predictive maintenance and aftermarket revenue.</strong></p>
</div>

---

## 1. Executive Summary & The Vision
Caterpillar is navigating a pivotal macroeconomic shift. To win in 2026 and beyond, solutions must address the evolving workforce, aggressive service revenue goals, and the zero-tolerance policy for unplanned downtime. 

**EagleZero is an "Expertise Multiplier."** It is not a digitized PDF checklist; it is an intelligent, voice-first, multimodal application that acts as a veteran mechanic looking over the shoulder of a novice. By fusing edge-based acoustic anomaly detection, real-time computer vision, and a direct integration into the CAT dealer ecosystem, EagleZero transforms a mandatory compliance task into a **predictive maintenance engine and a direct aftermarket sales funnel.**

---

## 2. The Market Reality & Value Proposition

### 🌊 The "Silver Tsunami" (The Skills Gap)
Master mechanics with 30 years of experience are retiring, leaving junior operators on the front lines. These new operators lack the tribal knowledge to spot subtle wear patterns—like a slightly bent linkage or a faint hydraulic hiss—before they cause catastrophic failure.
* **EagleZero Value:** Serves as the "Ghost of the Master Mechanic." Through Text-to-Speech (TTS) augmented coaching, it actively stops operators from making dangerous mistakes and guides them through complex diagnostic steps in real-time.

### 💰 The $28 Billion Services Mandate
Caterpillar's enterprise growth relies on doubling aftermarket parts, maintenance, and digital subscriptions.
* **EagleZero Value:** Every detected anomaly is an upsell opportunity. The app identifies the damage, matches it to the exact CAT Part Number via a vector catalog, and surfaces a 1-click CTA to order the replacement or dispatch a service tech.

### ⏱️ Zero Unplanned Downtime
Reactive maintenance costs enterprise mining and construction clients thousands of dollars per hour.
* **EagleZero Value:** Preventative triage through deep multimodal analysis (visual + acoustic) catches degradation weeks before a sheer break occurs.

---

## 3. Product Overview: The Core Workflows

### 🔍 Multimodal Active Inspection (`app/inspection.tsx`)
A hands-free, continuous vision and voice capture engine built for gloved operators in bright sunlight.
- **Voice-First Paradigm:** Operators narrate their walkaround (*"Lower step is bent inward"*). The AI handles data entry.
- **Live Adjudication:** Streams frames and audio segments to the backend, rendering a real-time feed that classifies components as `PASS`, `MONITOR`, or `CRITICAL`.
- **Emergency Interruption:** If a severe safety issue is detected (e.g., exposed high-voltage line), the app triggers haptic alarms and uses TTS to dictate immediate lock-out procedures pulled directly from the manual.

### 🎙️ Acoustic Engine Analyzer (`app/engine-diagnoser.tsx`)
Visuals cannot diagnose internal engine wear. The Engine Analyzer records brief clips of the running equipment to perform acoustic triage.
- **Non-Verbal Triage:** Detects "deep metallic knocking" or "rattling" that visual inspections miss, flagging them for deeper mechanical review.

### 🛒 The Part Picker Funnel (`app/parts-picker.tsx`)
The primary revenue generation pipeline.
- When a broken component is photographed, the app extracts its physical signature (geometry, material, condition).
- It queries the Caterpillar catalog and returns the top matching parts with a direct **"Order from Dealer"** button.

---

## 4. Deep Technical Architecture

The EagleZero platform is a distributed architecture consisting of a highly-optimized React Native frontend and a sophisticated Python-based AI microservice (`gptagent.py`).

### Frontend: Edge-Optimized UX (React Native / Expo)
Designed specifically for the physical realities of the job site:
- **Environment Context UI:** High-contrast Dark Charcoal (`#121212`) background for glare reduction, massive `64x64 pt` minimum touch targets for gloved fingers, and Cat Yellow (`#FFB300`) action accents.
- **Reactive Sensor Array:** Uses `expo-camera` for real-time frame extraction (with custom gesture-handler pinch-to-zoom and tap-to-focus) and `expo-av` for continuous voice narration splicing.
- **State Management:** `Zustand` drives the synchronous Real-Time AI Feed and builds the ongoing state of the `latestReport` without blocking the main UI thread.

### AI Backend: Multimodal Adjudication (`gptagent.py`)
A comprehensive REST API utilizing state-of-the-art foundation models and specialized edge networks:

1. **Dynamic Context Generation (`/generate_checklist`):** 
   Instead of static prompts, the agent dynamically parses equipment-specific PDF manuals, extracts protocol requirements, and builds a tailored LLM context on the fly.
2. **Multimodal Fusion Engine (`/image`):** 
   Fuses visual frames with `Fast-Whisper` transcribed narration. It utilizes a two-stage evaluation:
   - **Expert Fallback:** A tiny Pass/Fail CNN (`tiny_pass_fail_cnn.pth`) runs inference to provide a baseline statistical hint.
   - **LLM Adjudication:** `gpt-4o` evaluates the frame+transcript+hint to confidently output a structured anomaly JSON, minimizing hallucination.
3. **Acoustic Novelty Detection (`/engine`):** 
   Audio WAV files are mapped into a latent space using **CLAP** (Contrastive Language-Audio Pretraining). The system calculates the euclidean distance/novelty score against a pre-trained tensor profile of "healthy" idling (`baseline_3066t.npz`). Anomalies trigger automatic warnings based on threshold standard deviations.
4. **Vectorized Part Retrieval (`/part-pick`):** 
   Generates a physical characteristic profile from a captured image and performs similarity searches against a local vectorstore (`cat_parts_characteristics.jsonl`). An LLM ranker performs the final selection pool reduction to ensure high-accuracy part number mapping.
5. **Automated Compliance (`/final-checklist`):** 
   Synthesizes the real-time session into a persistent state and programmatically fills legacy safety PDFs via `pdfmaker.py`, satisfying bureaucratic requirements with zero manual data entry.

---

## 5. The ROI & Future Roadmap

**Immediate ROI:**
- Drastically reduces inspection time by eliminating paper forms and manual data entry.
- Directly increases aftermarket parts revenue by removing friction between "Identification" and "Procurement."
- Lowers safety incidents through real-time procedural coaching.

**Data Flywheel (Future Roadmap):**
- **Fleet-Wide Contagion Alerts:** Aggregating wear patterns (e.g., specific hydraulic seals failing at 500 hours) across a quarry’s fleet to trigger preemptive inspections on sister machines.
- **Continuous Edge Training:** Every recorded engine anomaly and annotated image feeds back into refining the local expert CNNs and baseline acoustic tensors.

---

## 6. Local Development & Setup

### Prerequisites
- Node.js 18+
- npm or yarn
- Expo Go app on iOS/Android device

### Quick Start
```bash
# 1. Install frontend dependencies
npm install

# 2. Download Recommended Inter Fonts (macOS/Linux)
chmod +x scripts/download-fonts.sh
./scripts/download-fonts.sh

# 3. Start the Expo development server
npm start
```
*Scan the QR code in your terminal using your phone's camera (iOS) or the Expo Go app (Android).*

> **Note:** Ensure your backend GPT Agent (`gptagent.py`) is running locally or configured correctly in the app's environment for the multimodal, acoustic, and part-picking workflows to function.
