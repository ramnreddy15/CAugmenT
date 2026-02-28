// Font loading utility with fallback support
//
// Without font files in assets/fonts/, we return no custom fonts and the app
// uses system fonts. All fontFamily styles (e.g. 'Inter-Bold') will fall back
// to the platform default, so the app runs without downloading fonts.
//
// To use Inter fonts: download them to assets/fonts/ (see scripts/download-fonts.ps1)
// then uncomment the require() calls below and the getFonts implementation.

let fontsToLoad = {};

// Optional: load Inter fonts when files exist. Uncomment after adding assets/fonts/*.ttf:
// try {
//   fontsToLoad = {
//     'Inter-Bold': require('../assets/fonts/Inter-Bold.ttf'),
//     'Inter-SemiBold': require('../assets/fonts/Inter-SemiBold.ttf'),
//     'Inter-Medium': require('../assets/fonts/Inter-Medium.ttf'),
//     'Inter-Regular': require('../assets/fonts/Inter-Regular.ttf'),
//   };
// } catch (e) {}

export const getFonts = () => fontsToLoad;

export const fontFamilies = {
  bold: 'Inter-Bold',
  semiBold: 'Inter-SemiBold',
  medium: 'Inter-Medium',
  regular: 'Inter-Regular',
};

export const getFontFamily = (weight = 'regular') => {
  return fontFamilies[weight] || fontFamilies.regular;
};
