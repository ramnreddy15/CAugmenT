# EagleZero - AI-Powered Inspection App

A modern React Native app built with Expo for AI-powered equipment inspections. Capture photos, generate detailed reports, and identify parts using advanced AI technology.

## Features

- 📸 **Photo Capture**: Take multiple photos during inspections
- 🤖 **AI Report Generation**: Automatically generate comprehensive inspection reports
- 🔍 **Parts Identification**: Visual parts identification with fitment certainty
- 📊 **Detailed Analytics**: Efficiency and safety scores with actionable insights
- 🎨 **Modern UI**: Beautiful animations and design with gradient themes
- 📱 **Expo Go Compatible**: Test directly on your iPhone using Expo Go

## Prerequisites

- Node.js (v16 or higher)
- npm or yarn
- Expo Go app installed on your iPhone ([iOS App Store](https://apps.apple.com/app/expo-go/id982107779))
- iOS device or simulator

## Setup Instructions

1. **Install Dependencies**
   ```bash
   npm install
   ```

2. **Install Fonts**
   The app uses Inter font family. Download the fonts from [Google Fonts](https://fonts.google.com/specimen/Inter) and place them in the `assets/fonts/` directory:
   - Inter-Bold.ttf
   - Inter-SemiBold.ttf
   - Inter-Medium.ttf
   - Inter-Regular.ttf

   Alternatively, you can use the provided script:
   ```bash
   # On macOS/Linux
   ./scripts/download-fonts.sh
   
   # Or manually create the fonts directory and download from:
   # https://github.com/rsms/inter/releases
   ```

3. **Create Assets**
   Create placeholder images in the `assets/` directory:
   - `icon.png` (1024x1024)
   - `splash.png` (1242x2436)
   - `adaptive-icon.png` (1024x1024)
   - `favicon.png` (48x48)

   Or use Expo's asset generation:
   ```bash
   npx expo install expo-asset
   ```

4. **Start the Development Server**
   ```bash
   npm start
   ```

5. **Run on iPhone**
   - Open Expo Go app on your iPhone
   - Scan the QR code displayed in the terminal
   - The app will load on your device

## Project Structure

```
eaglezero/
├── App.js                 # Main app entry point
├── screens/
│   ├── HomeScreen.js      # Main dashboard
│   ├── CameraScreen.js    # Photo capture interface
│   ├── ReportScreen.js    # AI-generated report display
│   └── HistoryScreen.js   # Inspection history
├── services/
│   └── api.js            # Fake API service (replace with real API)
├── assets/
│   └── fonts/            # Inter font files
└── package.json
```

## API Integration

The app currently uses a fake API service located in `services/api.js`. To connect to your backend:

1. Update the `apiService` in `services/api.js`
2. Replace the fake functions with actual API calls
3. Update the base URL and endpoints as needed

Example:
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
  // ... other methods
};
```

## Features Overview

### Home Screen
- Modern gradient design
- Quick access to new inspections
- Statistics dashboard
- Navigation to history

### Camera Screen
- Real-time camera preview
- Multiple photo capture
- Gallery integration
- Photo management (add/remove)

### Report Screen
- AI-generated inspection summary
- Categorized issues (safety, maintenance)
- Parts identification with fitment scores
- AI insights and recommendations
- Photo analysis

### History Screen
- Past inspection reports
- Quick status overview
- Easy navigation to detailed reports

## Design System

- **Primary Colors**: Dark blue gradient (#1a1a2e → #16213e → #0f3460)
- **Accent Color**: Cyan (#00d4ff)
- **Typography**: Inter font family
- **Animations**: React Native Reanimated
- **Gradients**: Expo Linear Gradient

## Technologies Used

- React Native
- Expo SDK 51
- React Navigation
- React Native Reanimated (animations)
- Expo Camera
- Expo Image Picker
- Expo Linear Gradient
- Expo Font

## Development Notes

- The app is optimized for iPhone but works on Android as well
- All animations use React Native Reanimated for smooth 60fps performance
- The fake API simulates a 2-second delay to mimic real network requests
- Photos are stored locally and passed between screens via navigation params

## Future Enhancements

- Voice input for inspection notes
- Offline mode with local storage
- Cloud sync for reports
- Real-time collaboration
- Advanced AI model integration
- Export reports as PDF
- Push notifications for critical issues

## License

MIT License - Feel free to use this project for your hackathon submission!

## Support

For issues or questions, please refer to the Expo documentation:
- [Expo Documentation](https://docs.expo.dev/)
- [React Native Documentation](https://reactnative.dev/)
