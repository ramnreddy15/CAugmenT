#!/bin/bash

# Script to download Inter font family
# Make sure you have curl installed

FONT_DIR="assets/fonts"
mkdir -p "$FONT_DIR"

echo "Downloading Inter font family..."

# Download Inter fonts from GitHub releases
BASE_URL="https://github.com/rsms/inter/raw/master/docs/font-files"

curl -L "${BASE_URL}/Inter-Regular.ttf" -o "${FONT_DIR}/Inter-Regular.ttf"
curl -L "${BASE_URL}/Inter-Medium.ttf" -o "${FONT_DIR}/Inter-Medium.ttf"
curl -L "${BASE_URL}/Inter-SemiBold.ttf" -o "${FONT_DIR}/Inter-SemiBold.ttf"
curl -L "${BASE_URL}/Inter-Bold.ttf" -o "${FONT_DIR}/Inter-Bold.ttf"

echo "Fonts downloaded successfully to ${FONT_DIR}/"
echo "Note: If downloads fail, manually download from https://github.com/rsms/inter/releases"
