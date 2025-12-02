const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(express.static(path.join(__dirname, '../public')));

const rooms = new Map();

wss.on('connection', (ws) => {
    console.log('Client connected');
    
    ws.on('message', (message) => {
        try {
            const data = JSON.parse(message);
            
            if (data.action === 'join') {
                const roomId = data.roomId || 'default';
                if (!rooms.has(roomId)) {
                    rooms.set(roomId, new Set());
                }
                rooms.get(roomId).add(ws);
                ws.roomId = roomId;
                console.log(`Client joined room: ${roomId}`);
                
                ws.send(JSON.stringify({ 
                    action: 'joined', 
                    roomId: roomId,
                    peers: rooms.get(roomId).size - 1
                }));
                
                broadcastToRoom(roomId, { 
                    action: 'peer-joined',
                    peerCount: rooms.get(roomId).size
                }, ws);
            }
            
            if (data.action === 'offer' || data.action === 'answer' || data.action === 'ice-candidate') {
                broadcastToRoom(ws.roomId, data, ws);
            }
            
        } catch (error) {
            console.error('Error handling message:', error);
        }
    });
    
    ws.on('close', () => {
        if (ws.roomId) {
            const room = rooms.get(ws.roomId);
            if (room) {
                room.delete(ws);
                if (room.size === 0) {
                    rooms.delete(ws.roomId);
                } else {
                    broadcastToRoom(ws.roomId, {
                        action: 'peer-left',
                        peerCount: room.size
                    }, ws);
                }
            }
        }
        console.log('Client disconnected');
    });
});

function broadcastToRoom(roomId, data, excludeWs) {
    const room = rooms.get(roomId);
    if (room) {
        room.forEach((ws) => {
            if (ws !== excludeWs && ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify(data));
            }
        });
    }
}

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});

