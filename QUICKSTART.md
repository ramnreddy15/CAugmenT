# Quick Start Guide

## 🚀 Get Running in 3 Steps

### 1. Install Dependencies
```bash
npm install
```

### 2. Download Fonts (Required for first run)
**Windows:**
```powershell
.\scripts\download-fonts.ps1
```

**macOS/Linux:**
```bash
chmod +x scripts/download-fonts.sh
./scripts/download-fonts.sh
```

**Or manually:** Download Inter fonts from https://github.com/rsms/inter/releases and place in `assets/fonts/`

### 3. Start the App
```bash
npm start
```

Then scan the QR code with Expo Go on your iPhone!

---

## ⚠️ Troubleshooting

### App crashes on startup?
- **Most likely cause:** Font files missing
- **Solution:** Run the font download script above, or temporarily comment out font requires in `utils/fonts.js`

### Can't connect / QR code times out?
- **Use tunnel mode** (works when phone and PC can’t talk on LAN):
  ```bash
  npm run start:tunnel
  ```
  Then scan the new QR code. First run may install `@expo/ngrok` and take a bit longer.
- Or: same WiFi as computer, and allow Node/Metro through Windows Firewall if prompted.

### Camera not working?
- Must test on real device (not simulator)
- Grant camera permissions when prompted

---

## 📱 Testing on iPhone

1. Install **Expo Go** from App Store
2. Run `npm start`
3. Scan QR code with iPhone camera or Expo Go app
4. App loads automatically!

---

## 🎨 Features

- ✅ Photo capture with camera
- ✅ AI report generation (fake API for now)
- ✅ Beautiful animations and modern UI
- ✅ Parts identification
- ✅ Inspection history

---

## 🔌 Connecting to Real API

Edit `services/api.js` and replace fake functions with real API calls:

```javascript
const API_BASE_URL = 'https://your-api.com';

export const apiService = {
  generateReport: async (photos, metadata) => {
    const response = await fetch(`${API_BASE_URL}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ photos, metadata }),
    });
    return response.json();
  },
};
```

---

That's it! Happy coding! 🎉
