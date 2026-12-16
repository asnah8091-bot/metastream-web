#!/bin/zsh
cd "$(dirname "$0")" || exit 1
echo "Starting MetaSerch PWA server on http://localhost:8787 ..."
echo "Same Wi-Fi LAN URL: http://$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || echo localhost):8787"
PORT=8787 HOST=0.0.0.0 node server/dist/index.js
