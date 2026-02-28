# Cat Omni-Inspect (EagleZero)

![EagleZero Logo](./eaglezero_logo.png)

EagleZero is a voice-first, camera-native inspection workflow designed for heavy equipment field operations.  
It translates machine observations into structured inspection outcomes, actionable guidance, and service follow-up paths.

## Strategic Alignment

This project is positioned as a business solution aligned to Caterpillar priorities in 2025-2026:

- **Aftermarket Service Capture:** reduce friction between issue detection and service/parts action.
- **Operational Excellence:** standardize inspection quality across variable field conditions.
- **Workforce Augmentation:** support less-experienced technicians with contextual guidance.
- **Minimizing Unplanned Downtime:** improve early detection and intervention workflows.

## Product Positioning

EagleZero is not a static checklist digitization tool. It is an **inspection intelligence layer** that combines:

- visual evidence capture
- structured AI classification
- operator coaching prompts
- inspector override and scoring controls
- final report synthesis for service handoff

## Current Capabilities

### Active Inspection (`app/inspection.tsx`)

- Full-screen camera workflow optimized for field use
- Tap-to-focus and pinch-to-zoom interaction
- Periodic frame capture and AI analysis
- Voice output of inspector directions
- Real-time activity feed during processing
- Checkmark action generates a final checklist summary

### Inspection Summary (`app/report.tsx`)

- Displays full inspection result set (not only failures)
- Unknown/unscored items grouped in a collapsed section
- Unknown status rendered as neutral and excluded from score math
- Manual inspector override for status and score
- Per-item frame association shown in result cards
- Back navigation reopens camera to continue capture, then regenerate summary

## API Integration

Configured in `src/services/inspectionApi.ts`.

- `PUT /generate_checklist`  
  initializes checklist context for selected machine part
- `PUT /image`  
  submits single-frame classification payload (`part`, `image_base64`, similarity controls)
- `PUT /final-checklist`  
  compiles final inspection checklist used by summary screen

## Data and Scoring Model

- State management: `src/store/inspectionStore.ts`
- Types: `src/types/inspection.ts`
- Result model supports `Unknown` status with `score = null`
- Overall score calculation excludes unscored items
- Critical findings still drive failed overall status

## Roadmap: High-Impact Extensions

Planned feature tracks to strengthen strategic value:

1. **1-Click Service Funnel**
   - map findings to part numbers, dealer availability, and service dispatch actions
2. **Augmented Coaching**
   - deliver stepwise operating guidance for critical safety conditions
3. **Acoustic Signal Triage**
   - add engine/asset audio capture to support non-visual anomaly detection
4. **Fleet Pattern Intelligence**
   - aggregate repeated wear signatures across machines for preemptive inspection alerts

## Local Development

### Prerequisites

- Node.js 18+
- npm
- Expo Go or local simulator/device tooling

### Install and Run

```bash
npm install
npm start
```

Common scripts:

- `npm run android`
- `npm run ios`
- `npm run web`
- `npm run typecheck`

## Repository Structure

```text
app/                    # Expo Router screens
src/components/         # UI and inspection cards
src/services/           # API integration and payload mapping
src/store/              # Zustand session and scoring state
src/types/              # Shared domain types
```

## Reference

- Product and UX baseline: `../SPEC.md`
