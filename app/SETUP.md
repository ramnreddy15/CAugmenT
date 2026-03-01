# Setup Guide

## Prerequisites

- Node.js 18 or later
- npm or yarn
- Expo Go app installed on an iOS or Android device

## Step 1: Install Dependencies

```bash
npm install
```

## Step 2: Download Fonts

The app uses the Inter typeface for a consistent cross-platform experience. Custom fonts are optional; the app falls back to system fonts if they are not present.

**macOS / Linux:**

```bash
chmod +x scripts/download-fonts.sh
./scripts/download-fonts.sh
```

**Windows (PowerShell):**

```powershell
.\scripts\download-fonts.ps1
```

**Manual download:** Obtain Inter-Regular, Inter-Medium, Inter-SemiBold, and Inter-Bold from [github.com/rsms/inter/releases](https://github.com/rsms/inter/releases) and place them in `assets/fonts/`.

## Step 3: Placeholder Assets (Optional)

The app runs without custom image assets. To eliminate placeholder warnings, create the following files in `assets/`:

- `icon.png` (1024x1024)
- `splash.png` (1242x2436)
- `adaptive-icon.png` (1024x1024)
- `favicon.png` (48x48)

## Step 4: Start the Development Server

```bash
npm start
```

## Step 5: Connect a Device

1. Ensure the device and development machine are on the same Wi-Fi network.
2. Open the Expo Go app (or use the iOS Camera app on iOS 11+) and scan the QR code displayed in the terminal.
3. The app will load on the device.

For environments where LAN connectivity is unreliable, use tunnel mode:

```bash
npm run start:tunnel
```

This installs `@expo/ngrok` on first run and routes traffic through a public tunnel.

## Backend Configuration

The AI workflows (inspection, parts picker, engine analyzer) require the backend to be running. Start the FastAPI agent:

```bash
python gptagent.py --host 0.0.0.0 --port 8081
```

The frontend API base URL is configured in `src/services/inspectionApi.ts`. Update it to point to the backend host if running on a different machine or port.

## Troubleshooting

**Fonts not loading:** Verify font files are present in `assets/fonts/` with exact filenames (case-sensitive). The app will use system fonts as a fallback.

**Camera not working:** Camera requires a physical device. Simulators do not support camera capture. Grant camera permissions when prompted.

**App crashes on startup:** Run `npm install` to ensure all dependencies are present. Clear the Metro cache with `npx expo start -c`.

**Cannot connect to Expo Go:** Confirm both devices are on the same network. Check firewall settings. Try tunnel mode as described above.
