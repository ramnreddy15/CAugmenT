<div align="center">
  <img src="./eaglezero_logo.png" alt="EagleZero Logo" width="250"/>
  <h1>Cat Omni-Inspect (EagleZero)</h1>
  <p><strong>Transforming routine visual inspections into predictive maintenance and aftermarket revenue.</strong></p>
</div>

---

## 🏭 The Strategic Context: Caterpillar 2026

Caterpillar is navigating a pivotal macroeconomic shift. To win in 2026 and beyond, solutions must address three critical business pillars:

1. **The "Silver Tsunami" (The Skills Gap):** Master mechanics with 30 years of experience are retiring, leaving junior operators on the front lines.
2. **The $28 Billion Services Goal:** Growth relies on doubling aftermarket parts, maintenance, and digital subscriptions—every detected anomaly is an upsell opportunity.
3. **Zero Unplanned Downtime:** For mining and construction customers, reactive maintenance costs millions per hour. Uptime is the ultimate metric.

## 🚀 The Solution: EagleZero

**EagleZero is an "Expertise Multiplier."** It is not a digitized PDF checklist; it is an intelligent, voice-first, multimodal application that acts as a veteran mechanic looking over the shoulder of a novice. 

By analyzing live camera feeds and operator voice narration, EagleZero identifies subtle wear patterns, coaches the operator in real-time, and seamlessly funnels anomalies into the CAT dealer ecosystem.

---

## 🧠 Core Capabilities & Business Value

### 🛒 1-Click Service Funnel (Revenue Generation)
When the AI visually identifies a "Cracked Side Step" or "Leaking Hydraulic Seal," it doesn't just log a failure. It immediately maps the anomaly to the specific **CAT Part Number (e.g., #4T-0522)**, checks local dealer inventory, and surfaces a direct call-to-action to order the part or dispatch a service tech.

### 👻 "Ghost of the Master Mechanic" (Augmented Coaching)
To combat the skills gap, critical failures trigger immediate, contextual guidance. If the system flags a severe safety issue, it outputs actionable, step-by-step procedures pulled directly from CAT equipment manuals (e.g., *"1. Shut down engine. 2. Do not attempt restart. 3. Tag out ignition."*).

### 🧤 Field-Ready UX (Operational Excellence)
Built for the realities of the job site: bright sunlight, thick work gloves, and active machinery.
- **Voice-First Paradigm:** Operators narrate their walkaround; the AI handles the data entry.
- **Continuous AI Vision:** Real-time frame extraction with tap-to-focus and pinch-to-zoom.
- **High-Contrast, Large-Target UI:** Designed for low-glare visibility and zero-friction interaction.

---

## 🗺️ Vision & Roadmap

To fully realize the Digital Ecosystem, future extensions include:
- **Acoustic/Vibration Triage:** Recording 5 seconds of engine audio to detect "rattling" or "hissing" that visual inspections miss.
- **Fleet-Wide "Contagion" Alerts:** Aggregating specific wear patterns across a quarry's fleet to trigger preemptive inspections on sister machines.

---

## 📱 App Architecture & Flow

EagleZero is built on **React Native / Expo** with a Zustand state management layer, interfacing with a multimodal AI backend.

1. **Dashboard (`app/index.tsx`):** Fleet overview and inspection initialization.
2. **Active Inspection (`app/inspection.tsx`):** The multimodal capture engine. Streams camera frames and microphone audio while rendering a real-time AI processing feed.
3. **Summary & Checkout (`app/report.tsx`):** The final synthesis. Displays all scored findings, groups "Unknown" (unscored) items for manual inspector review, attaches the exact visual evidence for every item, and drives the aftermarket parts funnel.

---

## 🛠️ Local Development

### Prerequisites
- Node.js 18+
- npm or yarn
- Expo Go app on iOS/Android device

### Quick Start
```bash
# 1. Install dependencies
npm install

# 2. Start the Expo development server
npm start
```
*Scan the QR code in your terminal using your phone's camera (iOS) or the Expo Go app (Android).*
