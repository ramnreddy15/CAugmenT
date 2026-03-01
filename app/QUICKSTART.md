# Quick Start

## 1. Install

```bash
npm install
```

## 2. Download Fonts

**macOS / Linux:**

```bash
chmod +x scripts/download-fonts.sh
./scripts/download-fonts.sh
```

**Windows:**

```powershell
.\scripts\download-fonts.ps1
```

Alternatively, download Inter fonts from [github.com/rsms/inter/releases](https://github.com/rsms/inter/releases) and place them in `assets/fonts/`.

## 3. Start

```bash
npm start
```

Scan the QR code with Expo Go on your device.

## Troubleshooting

**App crashes on startup:** Font files may be missing. Run the font download script, or the app will fall back to system fonts automatically.

**QR code connection timeout:** Use tunnel mode for networks where LAN discovery fails:

```bash
npm run start:tunnel
```

**Camera not working:** Must test on a physical device. Grant camera permissions when prompted.

## Backend

The AI workflows require the backend to be running:

```bash
python gptagent.py --host 0.0.0.0 --port 8081
```

Update the API base URL in `src/services/inspectionApi.ts` if needed.

See `SETUP.md` for the full setup guide and `GPTAGENT_API_REFERENCE.md` for the API specification.
