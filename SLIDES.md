---
marp: true
theme: default
class: lead
paginate: true
backgroundColor: #121212
color: #FFFFFF
---

# CAugmenT: Omni-Inspect
## Project EagleZero

Transforming routine visual inspections into predictive maintenance and aftermarket revenue.

*HackIL 2026 -- Caterpillar Challenge*
Raghav Tirumale, Ram Reddy, Neil Deo, Ved Vyas

---

## The Strategic Context

Caterpillar faces three converging business pressures:

1. **The skills gap.** Master mechanics are retiring. Junior operators lack the tacit knowledge to catch subtle wear before it becomes catastrophic failure.
2. **The $28B services target.** Growth depends on doubling aftermarket parts, maintenance, and digital subscription revenue.
3. **Zero unplanned downtime.** Reactive maintenance costs mining and construction clients millions per hour. Proactive detection is essential.

---

## The Solution

CAugmenT is an expertise multiplier that fuses CAT Inspect and CAT AI Assistant into one intelligent, voice-first, multimodal application.

- Acts as a veteran mechanic guiding a novice operator.
- Analyzes live camera feeds, operator voice narration, and engine acoustic signatures.
- Converts every detected anomaly into a direct aftermarket parts order.
- Transforms a compliance task into a predictive maintenance engine and sales funnel.

---

## Workflow 1: Multimodal Inspection

Hands-free vision and voice capture for gloved operators in bright sunlight.

- **Voice-first operation.** Operators narrate their walkaround; AI handles data entry via faster-whisper transcription.
- **Two-stage evaluation.** A lightweight CNN provides a statistical hint, then GPT-4o Vision renders the final adjudication against the checklist and transcript.
- **Real-time coaching.** Critical findings trigger haptic feedback and spoken lockout/tagout instructions through the headset.
- **Automated compliance.** Dynamically generates checklists from equipment PDF manuals. Auto-fills legacy safety PDFs at the end of each session.

---

## Workflow 2: Visual Parts Picker

One-click service funnel to drive aftermarket revenue.

- Operator photographs a damaged component.
- GPT-4o-mini extracts physical signatures (geometry, material, color, condition).
- Vector similarity search against the `cat_parts_all` catalog returns ranked candidates.
- LLM ranker surfaces exact CAT part numbers with fitment confidence.
- Direct "Order from Dealer" action to streamline procurement.

---

## Workflow 3: Acoustic Engine Analyzer

Detecting internal degradation that visual inspections cannot reach.

- Records engine audio as 48 kHz, 16-bit linear PCM WAV.
- CLAP (Contrastive Language-Audio Pretraining) maps audio into a latent embedding space.
- Euclidean distance novelty scoring against a baseline tensor of healthy operation.
- Semantic text prompts describe detected anomalies (e.g., "deep metallic knocking").
- Triggers predictive maintenance alerts before catastrophic failure.

---

## Architecture: Frontend

**React Native / Expo -- field-ready edge application.**

- High-contrast light theme. Cat Yellow (`#FFC400`) accent. Minimum 54 pt touch targets.
- Zustand state management drives the real-time AI feed and rolling health score without blocking the UI thread.
- `expo-camera` with pinch-to-zoom and tap-to-focus gestures.
- `expo-av` for continuous narration recording, spliced per captured frame.
- `expo-speech` for TTS coaching on critical findings.

---

## Architecture: Backend

**Python / FastAPI -- multimodal AI microservice (`gptagent.py`).**

| Endpoint | Purpose |
|---|---|
| `/generate_checklist` | Parse equipment PDF, build LLM checklist prompt |
| `/image` | Frame evaluation: faster-whisper + CNN hint + GPT-4o Vision |
| `/part-pick` | Physical profiling + vector catalog search + LLM ranking |
| `/engine` | CLAP embedding + baseline novelty scoring |
| `/final-checklist` | Compile persistent state, generate filled safety PDF |

---

## Impact

- **Accelerated operations.** Eliminates paper forms and manual data entry.
- **Revenue growth.** Removes friction between damage identification and parts procurement.
- **Improved safety.** Real-time procedural coaching and lockout instruction delivery.
- **Data flywheel.** Every recorded anomaly feeds back into refining edge models and baseline tensors, enabling fleet-wide contagion alerts across sister machines.
