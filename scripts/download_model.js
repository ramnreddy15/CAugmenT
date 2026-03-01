const fs = require('fs');
const https = require('https');
const path = require('path');

const url = 'https://github.com/mrousavy/react-native-fast-tflite/raw/main/example/src/assets/model.tflite';
const destination = path.join(__dirname, '../assets/model.tflite');

console.log('Downloading tflite model...');

const file = fs.createWriteStream(destination);

https
    .get(url, (response) => {
        response.pipe(file);

        file.on('finish', () => {
            file.close();
            console.log(`Download complete! Model saved to ${destination}`);
        });
    })
    .on('error', (err) => {
        fs.unlink(destination, () => {
            console.error('Error downloading file:', err.message);
        });
    });
