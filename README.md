# WebRTC DataChannel + HLS Streaming (P2P Architecture)

P2P WebRTC DataChannel implementation with HLS streaming using Media Source Extensions (MSE). Uses PHP signaling server with APC store for peer discovery.

## Architecture

```
HLS Server (13.43.92.7)
    ↓
Source Peer (Browser 1)
    ├─ Loads HLS stream via hls.js
    ├─ Serves segments via WebRTC DataChannel
    └─ Registers in signaling.php (APC store)
        ↓
Client Peer (Browser 2)
    ├─ Connects to signaling.php
    ├─ Gets source peer info
    └─ Receives stream via P2P DataChannel
```

## Features

- **PHP Signaling Server**: Uses `signaling.php` with APC/APCu store
- **Peer Discovery**: New clients automatically find source peer
- **P2P Streaming**: Only source peer connects to HLS server, others get stream via DataChannel
- **Automatic Source Selection**: First peer becomes source, others connect to it
- **HLS Integration**: Uses hls.js for HLS playback

## Setup

1. **Signaling Server**: `signaling.php` is located at `/home/php/signaling.php`
   - Uses APC/APCu store to share peer list
   - Accessible at: `http://13.43.92.7/signaling.php`

2. **Start the WebRTC server:**
   ```bash
   cd /home/ubuntu/webRTC_DataChannel
   npm start
   ```
   Server runs on port 3001.

3. **Open browser:**
   - Go to `http://localhost:3001`
   - Click "Connect" - first client becomes source peer
   - Open another tab/window - new client connects to source peer via P2P

## How It Works

### Source Peer (First Client)
1. Connects to signaling server
2. Registers as source peer (with `isSource=true`)
3. Creates WebRTC offer and stores in APC
4. Loads HLS stream from `http://13.43.92.7`
5. Sends segments via DataChannel to connected peers

### Client Peer (Subsequent Clients)
1. Connects to signaling server
2. Checks for existing source peer
3. Gets source peer's offer from APC store
4. Creates answer and establishes DataChannel connection
5. Receives segments via P2P DataChannel
6. Plays stream using hls.js

## Signaling Server API

- **GET `?action=get-peer`**: Get available source peer
- **POST `action=register`**: Register as peer
- **POST `action=update-peer`**: Update peer info (offer/answer/ICE candidates)
- **POST `action=get-peer-updates`**: Get updates for a peer
- **GET `?action=list-peers`**: List all peers

## Configuration

- **HLS Server**: Set `HLS_SERVER` in `app.js` (default: `http://13.43.92.7`)
- **Signaling Server**: Set `SIGNALING_SERVER` in `app.js` (default: `http://13.43.92.7/signaling.php`)
- **Server Port**: Set `PORT` environment variable (default: 3001)

## Testing P2P

1. Open first browser tab → Click "Connect" → Click "Start HLS Stream"
2. Open second browser tab → Click "Connect"
3. First tab will serve stream via DataChannel
4. Second tab will receive stream via P2P DataChannel
