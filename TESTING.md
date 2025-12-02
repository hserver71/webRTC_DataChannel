# Testing Guide

## Issue: Second Peer Cannot Connect

**Problem**: Second peer gets stuck at "Connecting to peer..." status

**Root Cause**: Timing issue - client peer tries to connect before source peer has created the offer

## Solution Applied

1. Added retry mechanism to wait for offer from source peer
2. Added offer broadcast when source peer creates it
3. Improved offer/answer exchange handling
4. Added connection state logging

## How to Test

1. **First Peer (Source)**:
   - Open browser tab 1
   - Go to `http://localhost:3001`
   - Click "Connect"
   - Click "Start HLS Stream"
   - Should show "Source Peer" status

2. **Second Peer (Client)**:
   - Open browser tab 2
   - Go to `http://localhost:3001`
   - Click "Connect"
   - Should automatically connect to source peer
   - Should show "Connected to Peer" status

## Expected Log Flow

**Source Peer:**
```
- My Peer ID: peer_xxx
- WebSocket connected
- Registered as source peer
- HLS manifest parsed
```

**Client Peer:**
```
- My Peer ID: peer_yyy
- WebSocket connected
- Found source peer: peer_xxx
- Registered as client peer
- Received offer from peer
- Created and set local answer
- Connection state: connected
- DataChannel opened
```

## Debug Steps

If connection fails:
1. Check browser console for errors
2. Verify signaling server is running on port 3002
3. Check WebSocket connection status
4. Verify offer/answer exchange in logs

