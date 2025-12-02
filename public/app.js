const HLS_SERVER = 'http://13.43.92.7';
const SIGNALING_WS = 'ws://localhost:3002';
let ws = null;
let pc = null;
let dataChannel = null;
let hls = null;
let myPeerId = null;
let connectedPeerId = null;
let isSourcePeer = false;
let segmentQueue = [];

const video = document.getElementById('video');
const statusEl = document.getElementById('status');
const peerCountEl = document.getElementById('peerCount');
const logDiv = document.getElementById('log');
const connectBtn = document.getElementById('connectBtn');
const startStreamBtn = document.getElementById('startStreamBtn');
const sendDataBtn = document.getElementById('sendDataBtn');

function log(msg) {
    const p = document.createElement('div');
    p.textContent = new Date().toLocaleTimeString() + ' ' + msg;
    logDiv.appendChild(p);
    logDiv.scrollTop = logDiv.scrollHeight;
    console.log(msg);
}

function updateStatus(status) {
    statusEl.textContent = status;
}

function updatePeerCount(count) {
    peerCountEl.textContent = count;
}

connectBtn.addEventListener('click', connect);
startStreamBtn.addEventListener('click', startHLSStream);
sendDataBtn.addEventListener('click', sendTestData);

function connect() {
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.close();
    }
    
    updateStatus('Connecting...');
    myPeerId = 'peer_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    log(`My Peer ID: ${myPeerId}`);
    
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsHost = SIGNALING_WS.replace(/^ws/, protocol === 'wss:' ? 'wss' : 'ws').replace('localhost', window.location.hostname);
    
    ws = new WebSocket(wsHost);
    
    ws.onopen = () => {
        log('WebSocket connected to signaling server');
        updateStatus('Connected');
        checkForPeers();
    };
    
    ws.onmessage = async (event) => {
        const data = JSON.parse(event.data);
        log(`Received: ${data.action}`);
        
        if (data.action === 'registered') {
            myPeerId = data.peerId;
            isSourcePeer = data.isSource || false;
            log(`Registered as ${isSourcePeer ? 'source' : 'client'} peer`);
        }
        
        if (data.action === 'peer-found') {
            log('Found source peer: ' + data.peer.peerId);
            await connectToPeer(data.peer);
        }
        
        if (data.action === 'peer-not-found') {
            log('No peers found, becoming source peer');
            await becomeSourcePeer();
        }
        
        if (data.action === 'offer') {
            log('Received offer broadcast from peer: ' + (data.fromPeerId || 'unknown'));
            if (!isSourcePeer && connectedPeerId && connectedPeerId === data.fromPeerId) {
                await handleOffer(data.offer);
            } else if (!isSourcePeer && !connectedPeerId) {
                connectedPeerId = data.fromPeerId;
                await handleOffer(data.offer);
            }
        }
        
        if (data.action === 'answer') {
            const answer = data.answer || data;
            log('Received answer from peer');
            if (isSourcePeer) {
                await handleAnswer(answer);
            }
        }
        
        if (data.action === 'ice-candidate') {
            await handleIceCandidate(data.candidate);
        }
        
        if (data.action === 'peer-updated') {
            if (data.offer && !isSourcePeer && pc) {
                const offer = typeof data.offer === 'string' ? JSON.parse(data.offer) : data.offer;
                log('Received offer update from source peer');
                await handleOffer(offer);
            }
            if (data.answer && pc && pc.signalingState === 'have-local-offer') {
                const answer = typeof data.answer === 'string' ? JSON.parse(data.answer) : data.answer;
                log('Received answer update from peer');
                await pc.setRemoteDescription(new RTCSessionDescription(answer));
            }
        }
        
        if (data.action === 'peer-updates') {
            if (!isSourcePeer && data.offer && pc && pc.signalingState === 'stable') {
                const offer = typeof data.offer === 'string' ? JSON.parse(data.offer) : data.offer;
                log('Received offer from peer-updates');
                await handleOffer(offer);
            }
            if (!isSourcePeer && data.answer && pc) {
                const answer = typeof data.answer === 'string' ? JSON.parse(data.answer) : data.answer;
                if (pc.signalingState === 'have-local-offer') {
                    await pc.setRemoteDescription(new RTCSessionDescription(answer));
                }
            }
            if (data.iceCandidates && Array.isArray(data.iceCandidates)) {
                for (const candidate of data.iceCandidates) {
                    if (candidate && pc.remoteDescription) {
                        const cand = typeof candidate === 'string' ? JSON.parse(candidate) : candidate;
                        try {
                            await pc.addIceCandidate(new RTCIceCandidate(cand));
                        } catch (e) {
                            // Ignore duplicate candidates
                        }
                    }
                }
            }
        }
        
        if (data.action === 'peer-left') {
            log(`Peer left: ${data.peerId}`);
        }
    };
    
    ws.onerror = (error) => {
        log('WebSocket error: ' + error);
        updateStatus('Error');
    };
    
    ws.onclose = () => {
        log('WebSocket closed');
        updateStatus('Disconnected');
    };
}

async function checkForPeers() {
    setupWebRTC();
    
    ws.send(JSON.stringify({
        action: 'get-peer',
        roomId: 'default'
    }));
}

async function becomeSourcePeer() {
    isSourcePeer = true;
    updateStatus('Source Peer');
    
    setupWebRTC();
    
    ws.send(JSON.stringify({
        action: 'register',
        peerId: myPeerId,
        roomId: 'default',
        isSource: true
    }));
    
    const offer = await createOffer();
    
    ws.send(JSON.stringify({
        action: 'update-peer',
        offer: offer
    }));
    
    startStreamBtn.disabled = false;
    sendDataBtn.disabled = false;
}

async function connectToPeer(peerInfo) {
    isSourcePeer = false;
    updateStatus('Connecting to peer...');
    connectedPeerId = peerInfo.peerId;
    
    setupWebRTC();
    
    ws.send(JSON.stringify({
        action: 'register',
        peerId: myPeerId,
        roomId: 'default',
        isSource: false
    }));
    
    if (peerInfo.offer) {
        log('Found offer in peer info, handling...');
        await handleOffer(peerInfo.offer);
    } else {
        log('No offer in peer info, waiting for offer broadcast...');
        setTimeout(() => {
            if (pc && pc.signalingState === 'stable') {
                ws.send(JSON.stringify({
                    action: 'get-peer-updates',
                    peerId: connectedPeerId
                }));
            }
        }, 500);
    }
    
    startStreamBtn.disabled = true;
    sendDataBtn.disabled = false;
}

async function createOffer() {
    if (!pc) {
        setupWebRTC();
    }
    
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    return offer;
}

function setupWebRTC() {
    if (!pc) {
        pc = new RTCPeerConnection({
            iceServers: [
                { urls: 'stun:stun.l.google.com:19302' }
            ]
        });
        
        pc.onicecandidate = (event) => {
            if (event.candidate && ws && ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({
                    action: 'ice-candidate',
                    candidate: event.candidate
                }));
            }
        };
        
        pc.ondatachannel = (event) => {
            log('✓ DataChannel event received from peer!');
            log(`  Label: ${event.channel.label}, ReadyState: ${event.channel.readyState}`);
            setupDataChannel(event.channel);
        };
        
        pc.onconnectionstatechange = () => {
            log(`Connection state: ${pc.connectionState}`);
            if (pc.connectionState === 'connected') {
                updateStatus(isSourcePeer ? 'Source (Connected)' : 'Connected to Peer');
            } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
                updateStatus('Connection Failed');
            }
        };
    }
    
    // Create DataChannel if source peer and DataChannel doesn't exist
    if (isSourcePeer && !dataChannel && pc) {
        log('Creating DataChannel for source peer...');
        dataChannel = pc.createDataChannel('hls-data', {
            ordered: true
        });
        log(`DataChannel created: label="${dataChannel.label}", id=${dataChannel.id}`);
        setupDataChannel(dataChannel);
    }
}

function setupDataChannel(channel) {
    dataChannel = channel;
    
    log(`Setting up DataChannel: label=${channel.label}, readyState=${channel.readyState}, id=${channel.id}`);
    
    if (channel.readyState === 'open') {
        log('DataChannel already open');
        onDataChannelOpen();
    }
    
    channel.onopen = () => {
        log('✓ DataChannel opened successfully!');
        onDataChannelOpen();
    };
    
    channel.onmessage = (event) => {
        if (event.data instanceof ArrayBuffer) {
            handleSegmentData(event.data);
        } else if (event.data instanceof Blob) {
            event.data.arrayBuffer().then(buffer => {
                handleSegmentData(buffer);
            });
        } else {
            try {
                const data = JSON.parse(event.data);
                log(`DataChannel JSON message: ${data.type || 'unknown'}`);
            } catch (e) {
                log(`DataChannel text message: ${event.data.length || 0} bytes`);
            }
        }
    };
    
    channel.onerror = (error) => {
        log('✗ DataChannel error: ' + error);
        console.error('DataChannel error details:', error);
        if (error.error) {
            log(`  Error code: ${error.error.code}, message: ${error.error.message}`);
        }
        updateStatus('DataChannel Error');
        log('⚠ Cannot recreate DataChannel - requires renegotiation. Please reconnect.');
    };
    
    channel.onclose = () => {
        log('DataChannel closed');
        updateStatus('DataChannel Closed');
        dataChannel = null;
        log('⚠ DataChannel closed. Cannot recreate without renegotiation. Please reconnect.');
    };
    
    function onDataChannelOpen() {
        updateStatus(isSourcePeer ? 'Source (Connected)' : 'Connected to Peer');
        
        if (!isSourcePeer) {
            log('✓ Ready to receive segments from source peer via DataChannel');
            segmentCounter = 0;
        } else {
            log('✓ Ready to send segments via DataChannel');
            
            // Process any queued segments
            processSegmentQueue();
        }
    }
}

async function handleOffer(offer) {
    if (!pc) {
        setupWebRTC();
    }
    
    if (pc.signalingState !== 'stable') {
        log(`Cannot handle offer, signaling state: ${pc.signalingState}`);
        return;
    }
    
    try {
        const offerObj = typeof offer === 'string' ? JSON.parse(offer) : offer;
        log('Processing offer...');
        await pc.setRemoteDescription(new RTCSessionDescription(offerObj));
        log('✓ Set remote description from offer');
        
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        log('✓ Created and set local answer');
        
        ws.send(JSON.stringify({
            action: 'answer',
            answer: answer
        }));
        
        ws.send(JSON.stringify({
            action: 'update-peer',
            answer: answer
        }));
        
        log('✓ Sent answer to source peer');
        
    } catch (error) {
        log('✗ Error handling offer: ' + error.message);
        console.error(error);
    }
}

async function handleAnswer(answer) {
    if (pc) {
        await pc.setRemoteDescription(new RTCSessionDescription(answer));
    }
}

async function handleIceCandidate(candidate) {
    if (pc && pc.remoteDescription) {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
    }
}

async function startHLSStream() {
    if (!isSourcePeer) {
        log('Only source peer can start HLS stream');
        return;
    }
    
    // Ensure WebRTC and DataChannel are set up
    if (!pc) {
        log('⚠ RTCPeerConnection not initialized. Setting up WebRTC...');
        setupWebRTC();
    }
    
    // Ensure DataChannel is created
    if (!dataChannel && pc) {
        log('⚠ DataChannel not found, creating now...');
        dataChannel = pc.createDataChannel('hls-data', {
            ordered: true
        });
        log(`✓ DataChannel created: label="${dataChannel.label}", id=${dataChannel.id}`);
        setupDataChannel(dataChannel);
    } else if (!dataChannel) {
        log('⚠ DataChannel not available. Cannot start stream.');
        return;
    }
    
    log('Starting HLS stream...');
    log(`DataChannel state: ${dataChannel ? dataChannel.readyState : 'null'}`);
    
    try {
        if (typeof Hls !== 'undefined' && Hls.isSupported()) {
            hls = new Hls({
                enableWorker: true,
                lowLatencyMode: true,
                backBufferLength: 90
            });
            
            const playlistUrl = `${HLS_SERVER}/?playlist=1`;
            hls.loadSource(playlistUrl);
            hls.attachMedia(video);
            
            hls.on(Hls.Events.MANIFEST_PARSED, () => {
                log('HLS manifest parsed');
                video.play();
            });
            
            hls.on(Hls.Events.ERROR, (event, data) => {
                if (data.fatal) {
                    log(`HLS error: ${data.type} - ${data.details}`);
                    if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
                        hls.startLoad();
                    } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
                        hls.recoverMediaError();
                    }
                }
            });
            
            hls.on(Hls.Events.FRAG_LOADED, (event, data) => {
                sendSegmentViaDataChannel(data.frag.url);
            });
            
        } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
            video.src = `${HLS_SERVER}/?playlist=1`;
            log('Using native HLS support');
        } else {
            log('HLS not supported in this browser');
        }
        
    } catch (error) {
        log('Error starting HLS: ' + error);
    }
}

let segmentCounter = 0;
let totalBytesReceived = 0;

function handleSegmentData(arrayBuffer) {
    segmentCounter++;
    totalBytesReceived += arrayBuffer.byteLength;
    const sizeKB = (arrayBuffer.byteLength / 1024).toFixed(2);
    const totalMB = (totalBytesReceived / (1024 * 1024)).toFixed(2);
    log(`✓ Received segment #${segmentCounter} via DataChannel: ${sizeKB} KB (Total: ${totalMB} MB)`);
}

function sendSegmentViaDataChannel(segmentUrl) {
    if (!isSourcePeer) {
        return;
    }
    
    // Ensure DataChannel exists - create it if needed
    if (!dataChannel && pc) {
        log('⚠ DataChannel is null, creating it now...');
        dataChannel = pc.createDataChannel('hls-data', {
            ordered: true
        });
        log(`✓ DataChannel created: label="${dataChannel.label}", id=${dataChannel.id}`);
        setupDataChannel(dataChannel);
    }
    
    // Check if DataChannel is ready and open
    if (!dataChannel) {
        log(`⚠ DataChannel is null, queuing segment`);
        segmentQueue.push(segmentUrl);
        return;
    }
    
    if (dataChannel.readyState !== 'open') {
        const state = dataChannel.readyState; // 'connecting', 'closing', 'closed'
        if (state === 'closed' || state === 'closing') {
            log(`⚠ DataChannel is ${state}, will not queue segment. Waiting for reconnection...`);
            dataChannel = null;
            return;
        }
        log(`⚠ DataChannel not open (state: ${state}), queuing segment`);
        segmentQueue.push(segmentUrl);
        return;
    }
    
    // DataChannel is ready, fetch and send segment
    const fullUrl = segmentUrl.startsWith('http') ? segmentUrl : `${HLS_SERVER}/${segmentUrl}`;
    fetch(fullUrl)
        .then(res => {
            if (!res.ok) {
                throw new Error(`HTTP ${res.status}`);
            }
            return res.arrayBuffer();
        })
        .then(buffer => {
            // Double-check DataChannel is still open before sending
            if (!dataChannel) {
                log(`⚠ DataChannel became null during fetch, queuing segment`);
                segmentQueue.push(segmentUrl);
                return;
            }
            
            const currentState = dataChannel.readyState;
            if (currentState !== 'open') {
                log(`⚠ DataChannel state changed to ${currentState} during fetch, skipping segment`);
                if (currentState === 'closed' || currentState === 'closing') {
                    dataChannel = null;
                }
                return; // Don't queue if closed/closing - it won't recover
            }
            
            try {
                dataChannel.send(buffer);
                log(`✓ Sent segment via DataChannel: ${(buffer.byteLength / 1024).toFixed(2)} KB`);
            } catch (error) {
                log(`✗ Error sending segment: ${error.message}`);
                // Check if DataChannel is now closed
                if (!dataChannel || dataChannel.readyState === 'closed' || dataChannel.readyState === 'closing') {
                    log(`⚠ DataChannel closed, cannot send segments until reconnected`);
                    dataChannel = null;
                }
            }
        })
        .catch(err => log(`✗ Error fetching segment from ${fullUrl}: ${err.message || err}`));
}

function processSegmentQueue() {
    if (!isSourcePeer || !dataChannel || dataChannel.readyState !== 'open') {
        return;
    }
    
    log(`Processing ${segmentQueue.length} queued segments...`);
    while (segmentQueue.length > 0) {
        const segmentUrl = segmentQueue.shift();
        sendSegmentViaDataChannel(segmentUrl);
    }
}

function sendTestData() {
    if (dataChannel && dataChannel.readyState === 'open') {
        const data = {
            type: 'test',
            message: 'Hello from P2P!',
            timestamp: Date.now()
        };
        dataChannel.send(JSON.stringify(data));
        log('Sent test data');
    }
}

window.addEventListener('beforeunload', () => {
    if (ws) {
        ws.close();
    }
});
