# Quick Setup Guide

## Step 1: Install Dependencies
```bash
npm install
```

## Step 2: Download Fonts (Optional but Recommended)

### Option A: Using Scripts
**Windows (PowerShell):**
```powershell
.\scripts\download-fonts.ps1
```

**macOS/Linux:**
```bash
chmod +x scripts/download-fonts.sh
./scripts/download-fonts.sh
```

### Option B: Manual Download
1. Visit https://github.com/rsms/inter/releases
2. Download the font files:
   - Inter-Regular.ttf
   - Inter-Medium.ttf
   - Inter-SemiBold.ttf
   - Inter-Bold.ttf
3. Place them in `assets/fonts/` directory

**Note:** The app will work without custom fonts (using system fonts), but custom fonts provide a better experience.

## Step 3: Create Placeholder Assets (Optional)

The app will work without these, but you can create simple placeholder images:

- `assets/icon.png` - 1024x1024 app icon
- `assets/splash.png` - 1242x2436 splash screen
- `assets/adaptive-icon.png` - 1024x1024 Android adaptive icon
- `assets/favicon.png` - 48x48 web favicon

Or use any image editor to create simple colored squares for now.

## Step 4: Start the App

```bash
npm start
```

## Step 5: Test on iPhone

1. Install **Expo Go** from the App Store on your iPhone
2. Make sure your iPhone and computer are on the same WiFi network
3. Scan the QR code shown in the terminal with:
   - **iOS Camera app** (iOS 11+)
   - Or **Expo Go app** (tap "Scan QR Code")

The app will load on your iPhone!

## Troubleshooting

### Fonts not loading?
- The app will automatically use system fonts if custom fonts aren't found
- Check that font files are in `assets/fonts/` directory
- Font file names must match exactly (case-sensitive)

### Camera not working?
- Make sure you grant camera permissions when prompted
- Check that you're testing on a real device (camera doesn't work in simulator)

### App crashes on startup?
- Make sure all dependencies are installed: `npm install`
- Clear cache: `npx expo start -c`
- Check that you're using Node.js v16 or higher

### Can't connect to Expo Go?
- Ensure both devices are on the same WiFi network
- Try using the tunnel option: `npx expo start --tunnel`
- Check firewall settings

## Next Steps

- Replace the fake API in `services/api.js` with your real backend
- Customize colors and styling in the screen files
- Add more features as needed

Happy coding! 🚀
