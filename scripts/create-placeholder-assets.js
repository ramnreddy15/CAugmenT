const fs = require('fs');
const path = require('path');

// Minimal 1x1 transparent PNG (valid for all asset types)
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const buf = Buffer.from(PNG_BASE64, 'base64');

const assetsDir = path.join(__dirname, '..', 'assets');
const files = ['icon.png', 'splash.png', 'adaptive-icon.png', 'favicon.png'];

if (!fs.existsSync(assetsDir)) fs.mkdirSync(assetsDir, { recursive: true });
files.forEach((f) => fs.writeFileSync(path.join(assetsDir, f), buf));
console.log('Created placeholder assets:', files.join(', '));
