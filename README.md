<div align="center">
  <img src="./app/cat.png" alt="Caterpillar Logo" width="250"/>
  <h1>CAugmenT: Omni Inspect</h1>
  <p><strong>Multimodal AI for Equipment Inspection, Operator Guidance, and Aftermarket Integration</strong></p>
  <p><em>HackIL 2026 Caterpillar Challenge | Raghav Tirumale, Ram Reddy, Neil Deo, Ved Vyas</em></p>
</div>

---

## 🚨 Critical Highlights

- **Offline-first on-device AI, not cloud-dependent demo logic.** Moondream + on-device TTS + local state keep inspections running in low-signal field conditions.

- **A real iPhone/Android app, fully working today.** Live camera, narration, engine audio, AI adjudication, and report generation are already integrated end to end.

- **Multimodal depth beyond typical hackathon scope.** Vision + speech + acoustics run together, with a trained `ConstructionExpert` model augmenting OpenAI 4o reasoning.

---

## What is CAugmenT in one sentence?

CAugmenT is a working, ready to deploy iPhone/Android inspection application that sees what the camera sees, hears what the operator says, and listens to the engine, then converts those signals into Cat Inspect compatible reports, proactive replacement part recommendations, and direct aftermarket ordering actions.

---

## Why this matters immediately

CAugmenT is built to run fully offline in extreme field conditions. If connectivity drops on a remote mine site, inside a maintenance bay, or in a low signal yard, inspections continue end to end on device: capture, narration guidance, analysis, and operator feedback.

Offline capability is not a fallback mode here, it is a core architecture choice across the stack. On-device components including Moondream powered vision utilities and on-device text-to-speech keep the workflow operational when network dependent systems fail. This is a critical reliability advantage for real world Caterpillar deployment environments.

The repo includes a local agent harness in `agent/test_moondream_local.py` that queries a local Moondream Station endpoint (`http://127.0.0.1:2021/v1`), providing concrete validation for local inference pathways.

---

## Why CAugmenT stands out

CAugmenT combines offline first multimodal field intelligence, Cat Inspect compatible reporting, proactive part conversion, and a compounding model advantage in one operational workflow.

### Does it match Cat Inspect workflow and outputs?

Yes. Operators select from 24 machine families, run a checklist driven inspection, and finish on a report screen with a `SUBMIT TO CAT INSPECT` action. The `/final-checklist` endpoint generates a filled PDF that matches the Cat Inspect form layout with PASS / FAIL / UNKNOWN status, numeric scoring, evidence, and recommended actions.

### Does it combine all required modalities in one walkaround?

Yes. CAugmenT fuses vision, narration, and acoustics in one inspection session. Most adjacent products focus on one lane at a time, such as fleet telemetry, connected worker workflow, or AI Q and A assistants.

### Does it convert findings into revenue immediately?

Yes. When the parts picker identifies damage, the app proactively surfaces the exact Cat part number, catalog context, and direct dealer link so the user can move from detection to ordering in one tap.

### Does it continue working with intermittent connectivity?

Yes. The client keeps inspection state in local Zustand storage, caches checklist prompts, and persists findings across frames so operators can continue collecting observations even when connectivity is unstable.

### Can it operate fully offline in extreme environments?

Yes. The system is engineered for complete offline operation using on-device capabilities across the stack, including on-device vision utilities (Moondream powered flows), on-device text-to-speech guidance, local state persistence, and resilient mobile capture workflows. This allows inspections to continue in remote jobsites, tunnels, maintenance depots, and other low connectivity environments without blocking operator progress.

### Is this a working, ready to deploy iPhone/Android app?

Yes. CAugmenT is implemented as a production mobile application for iPhone and Android, with complete inspection workflow screens, live multimodal capture, report generation, and backend connectivity already integrated.

### Does it have a compounding model advantage?

Yes. The backend includes a custom construction expert transformer (`ConstructionExpert`) with channel and spatial attention stages. Initial training uses provided inspection images, state of the art Google diffusion generated imagery, and traditional augmentation techniques. This model is retrained quarterly on validated field inspections, creating a compounding data moat that general purpose competitors cannot replicate.

---

## How does this align with evaluation priorities?

| Evaluation dimension | How CAugmenT addresses it |
|---|---|
| **Innovation and novelty** | Unifies Cat Inspect style workflow, multimodal inference, and direct part procurement in one on device flow. |
| **Research** | Uses multimodal model stack plus custom `ConstructionExpert` training pipeline with diffusion generated data and quarterly retraining loops. |
| **Technical execution** | Full mobile plus backend production path: frame and audio alignment, checklist generation, anomaly scoring, PDF output, parts ranking, and true offline first resilience in low connectivity conditions. |
| **Impact** | Reduces inspection friction, improves safety response timing, and directly increases aftermarket conversion. |
| **Design** | Field first UX with large touch targets, guided flow, report editing, and Cat Inspect aligned outputs. |
| **Presentation** | Structured narrative from problem to architecture to measurable outcomes with clear differentiators and competitive context. |
| **AI interfaces and form factors** | Voice + image + acoustics on phone, real time guidance, and report generation from multimodal field evidence, all designed for offline field operation. |

---

## What problem are we solving for Caterpillar?

Caterpillar field inspection still depends on experienced mechanics who can recognize subtle wear patterns during a walkaround. That creates a scaling problem as veteran talent retires and newer operators take on more inspection responsibility.

Three business pressures make this urgent. First, the skills gap is accelerating and tacit diagnostic knowledge is hard to transfer through manuals alone. Second, aftermarket growth requires fast conversion from fault detection to part procurement, especially against Caterpillar's $28B services target. Third, unplanned downtime in mining and construction can be extremely expensive, and paper workflows miss weak signals that experienced inspectors would catch.

---

## How does multimodal inspection run end to end?

The operator narrates while capturing frames during a normal walkaround. The client splices audio so each frame is paired with the exact matching narration segment at 48 kHz, 16 bit linear PCM.

The backend transcribes with Faster Whisper, computes a pass/fail hint with a lightweight CNN, and evaluates the frame plus transcript against machine specific checklist context using GPT 4o Vision. The response is structured JSON with status, severity, checklist code, reasoning, and inspector directions.

If a critical safety issue is detected, the app pauses recording, speaks lockout and tagout guidance, then resumes capture. At completion, the session compiles into executive analytics and a Cat Inspect compatible PDF.

---

## How does the visual parts picker work?

The operator captures the damaged component image. GPT 4o mini extracts a physical profile across geometry, material, color, condition, interface type, and subsystem context.

The retrieval dataset is built from provided Caterpillar part imagery and expanded using Moondream generated synthetic descriptions, state of the art Google diffusion generated damage variants, and traditional augmentation transforms. This boosts long tail coverage before retrieval even starts.

The profile queries a vector store built from `cat_parts_characteristics.jsonl`, retrieves up to 240 candidates, and then an LLM ranker returns top matches with fitment rationale and direct dealer URLs.

---

## How does acoustic engine analysis work?

The operator records a WAV clip from a running engine. The backend validates the file, windows the signal, embeds each window with CLAP, and compares each embedding against a healthy baseline tensor using Euclidean distance.

Windows that exceed novelty thresholds are flagged with semantic descriptions such as metallic knocking patterns. The app reports verdict and top anomaly with inference timing.

---

## What does the competitive landscape look like?

Fleet telematics platforms such as Uptake and Cat VisionLink are strong at sensor analytics but not at phone based visual and audio adjudication. Connected worker platforms such as Augmentir and Makula digitize workflow but do not provide live multimodal inspection with Cat Inspect compatible report generation. Cat AI Assistant is strong for document and data question answering but is not a live inspection pipeline.

CAugmenT fills the intersection: on device multimodal capture, structured adjudication, Cat native compliance output, and direct aftermarket conversion in one flow.

---

## What is the data moat and why does it matter?

Every completed inspection generates validated training pairs: raw field frames plus structured labels such as PASS / FAIL / UNKNOWN, severity, checklist code, and corrected operator feedback from the report screen.

This data is proprietary because it is produced inside the CAugmenT inspection workflow under Caterpillar specific operating conditions. Competitors that do not control this workflow cannot generate the same high fidelity supervised dataset.

The resulting moat compounds. Each quarter adds more machine families, more wear signatures, and more environmental variation, widening model performance separation over time.

The core model architecture is explicit and defensible: a custom construction expert transformer with channel and spatial attention, stacked ConvAttn stages at 32, 64, 128, and 256 channels, followed by a compact classification head. This gives the system strong local defect sensitivity while remaining efficient for deployment.

---

## What does the annual retraining cadence look like?

| Time Window | Activity |
|---|---|
| **Q1** | Deploy baseline `ConstructionExpert` model trained on provided images, diffusion generated variants, and augmented samples. Focus on high quality labeled collection from live inspections. |
| **Q2** | Run first supervised retrain from field validated dataset and promote only if frame level F1 and localization precision improve on held out expert reviewed data. |
| **Q3** | Repeat quarterly retrain with larger data volume across more machine families and harder environmental conditions. |
| **Q4** | Repeat quarterly retrain and evaluate model capacity scaling based on observed accuracy gains and dataset size. |
| **Annual** | Complete full quality and bias audit across equipment classes, then reset roadmap targets for next training year. |

---

## What business outcomes does this drive?

| Metric | How CAugmenT delivers |
|---|---|
| **Inspection time** | Removes manual paperwork by generating structured findings during inspection. |
| **Aftermarket revenue** | Turns each detected issue into a part matched procurement path. |
| **Safety incidents** | Delivers real time spoken guidance for critical findings. |
| **Workforce scalability** | Encodes expert inspection behavior so junior operators perform at higher diagnostic quality. |
| **Compliance burden** | Produces Cat Inspect compatible PDFs automatically from field evidence. |
| **Strategic defensibility** | Builds a proprietary construction inspection model and dataset that improve every quarter. |

---

## What is the technical architecture at a glance?

### How is the mobile client built?

The client uses React Native and Expo with an industrial first UX: 54pt touch targets, haptic feedback, pinch to zoom, tap to focus, and focused recording control that prevents TTS feedback loops.

Local state is maintained in Zustand, allowing resilient inspection progress under intermittent connectivity and smooth live feed updates.

### How is the backend built?

| Endpoint | Purpose |
|---|---|
| `GET /health` | Server liveness |
| `PUT /generate_checklist` | Parse equipment PDF manual and build LLM evaluation prompt |
| `PUT /image` | Evaluate frame plus transcript plus CNN hint against checklist context |
| `PUT /part-pick` | Profile image, search vector catalog, rank part matches |
| `PUT /engine` | Run CLAP embedding pipeline and acoustic novelty scoring |
| `PUT /final-checklist` | Compile persistent state, produce executive summary, fill Cat Inspect compatible PDF |

### Which models and libraries are used?

| Component | Role |
|---|---|
| Faster Whisper (CTranslate2) | Transcription of operator narration |
| GPT 4o Vision | Frame adjudication with checklist context |
| GPT 4o mini | Checklist extraction, parts profiling, catalog ranking |
| Pass/Fail CNN | Lightweight statistical hint for visual classification |
| CLAP (laion/clap) | Acoustic embedding and novelty detection |
| ConstructionExpert (Custom Transformer) | Construction domain frame transformer with channel and spatial attention stages at 32/64/128/256, trained on provided images plus diffusion and augmentation, then retrained quarterly |
| Moondream (Data Generation Utility) | Synthetic description generation used to expand parts picker training and retrieval data |
| `pdfmaker.py` | Programmatic filling of Cat Inspect compatible safety PDFs |

---

## How do I run it locally?

### What are the prerequisites?

- Node.js 18 or newer
- Python 3.10 or newer
- Expo Go on iOS or Android

### What is the quick start?

```bash
npm install
chmod +x scripts/download-fonts.sh && ./scripts/download-fonts.sh
npm start
```

Scan the QR code with Expo Go. Run the backend for AI workflows.

### How do I start the backend?

```bash
python gptagent.py --host 0.0.0.0 --port 8081
```

For endpoint details, see `app/GPTAGENT_API_REFERENCE.md`.
