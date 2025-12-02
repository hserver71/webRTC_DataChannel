# Connection Fix for Second Peer

## Problem
Second peer gets stuck at "Connecting to peer..." status after receiving "peer-found" message.

## Root Cause
The client peer receives the source peer info but the offer might not be immediately available, causing the connection to hang.

## Fixes Applied

1. **Improved Offer Handling**: Added better checks for offer availability
2. **Offer Broadcast**: Signaling server now broadcasts offers to all peers in room
3. **Connection State Monitoring**: Added connection state logging
4. **Better Error Handling**: Added error messages for debugging

## Testing Steps

1. **Start Signaling Server:**
   ```bash
   cd /home/ubuntu/signaling-server
   npm start
   ```

2. **First Peer (Source):**
   - Open browser → `http://localhost:3001`
   - Click "Connect"
   - Click "Start HLS Stream"
   - Should show "Source Peer"

3. **Second Peer (Client):**
   - Open another browser tab → `http://localhost:3001`
   - Click "Connect"
   - Should automatically connect and show "Connected to Peer"

## Debug Checklist

If connection fails, check:
- [ ] Signaling server is running (port 3002)
- [ ] Source peer created offer (check logs)
- [ ] Client peer received offer (check logs)
- [ ] WebRTC connection state changes
- [ ] DataChannel opened successfully

## Expected Log Sequence

**Source Peer:**
```
- Registered as source peer
- Created offer
- Set local description
```

**Client Peer:**
```
- Found source peer
- Registered as client peer
- Received offer from peer
- Created and set local answer
- Connection state: connected
- DataChannel opened
```

