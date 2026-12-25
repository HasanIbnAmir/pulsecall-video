(() => {
  'use strict';

  // ==================== DOM ELEMENTS ====================
  const lobbyView = document.getElementById('lobbyView');
  const lobbyPreview = document.getElementById('lobbyPreview');
  const lobbyPreviewPlaceholder = document.getElementById('lobbyPreviewPlaceholder');
  const lobbyPreviewMessage = document.getElementById('lobbyPreviewMessage');
  const createCallBtn = document.getElementById('createCallBtn');
  const joinForm = document.getElementById('joinForm');
  const joinInput = document.getElementById('joinInput');

  const callView = document.getElementById('callView');
  const remoteVideo = document.getElementById('remoteVideo');
  const remoteCamOff = document.getElementById('remoteCamOff');
  const remoteMutedBadge = document.getElementById('remoteMutedBadge');

  const localPip = document.getElementById('localPip');
  const localVideo = document.getElementById('localVideo');
  const localCamOff = document.getElementById('localCamOff');

  const statusDot = document.getElementById('statusDot');
  const statusText = document.getElementById('statusText');
  const callTimerEl = document.getElementById('callTimer');
  const topCopyBtn = document.getElementById('topCopyBtn');

  const waitingCard = document.getElementById('waitingCard');
  const shareLinkInput = document.getElementById('shareLinkInput');
  const copyLinkBtn = document.getElementById('copyLinkBtn');
  const nativeShareBtn = document.getElementById('nativeShareBtn');

  const flipCamBtn = document.getElementById('flipCamBtn');
  const toggleCamBtn = document.getElementById('toggleCamBtn');
  const toggleMicBtn = document.getElementById('toggleMicBtn');
  const endCallBtn = document.getElementById('endCallBtn');

  const modalOverlay = document.getElementById('modalOverlay');
  const modalTitle = document.getElementById('modalTitle');
  const modalMessage = document.getElementById('modalMessage');
  const modalPrimaryBtn = document.getElementById('modalPrimaryBtn');
  const modalSecondaryBtn = document.getElementById('modalSecondaryBtn');

  const toastEl = document.getElementById('toast');

  // ==================== APP STATE ====================
  const PEER_PREFIX = 'pulsecall-v1-';
  const ICE_CONFIG = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
      { urls: 'stun:stun3.l.google.com:19302' }
    ]
  };

  let peer = null;
  let activeCall = null;
  let dataConn = null;
  let localStream = null;

  let currentRoomId = null;
  let isHost = false;
  let isConnected = false;
  let audioEnabled = true;
  let videoEnabled = true;
  let currentFacingMode = 'user';
  let currentVideoDeviceId = null;

  let callTimerInterval = null;
  let callSeconds = 0;
  let hudHideTimer = null;
  let toastTimer = null;

  // PiP corner state ('br', 'bl', 'tr', 'tl')
  let pipCorner = 'br';
  let isDraggingPip = false;
  let dragOffsetX = 0;
  let dragOffsetY = 0;

  // ==================== UTILITIES ====================
  function generateRoomId() {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    const part = (len) => {
      let s = '';
      const arr = new Uint32Array(len);
      crypto.getRandomValues(arr);
      for (let i = 0; i < len; i++) {
        s += chars[arr[i] % chars.length];
      }
      return s;
    };
    return `${part(3)}-${part(4)}-${part(3)}`;
  }

  function getRoomUrl(roomId) {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('call', roomId);
    return url.toString();
  }

  function getHomeUrl() {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    return url.toString();
  }

  function getRoomIdFromLocation() {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('call') || params.get('room');
    if (fromQuery) return sanitizeRoomId(fromQuery);

    const hashMatch = window.location.hash.match(/^#\/?call\/([a-zA-Z0-9_-]+)/);
    if (hashMatch) return sanitizeRoomId(hashMatch[1]);

    return null;
  }

  function sanitizeRoomId(raw) {
    const cleaned = String(raw || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    return cleaned.slice(0, 48) || null;
  }

  function parseRoomInput(value) {
    const trimmed = value.trim();
    if (!trimmed) return null;
    try {
      const url = new URL(trimmed);
      const q = url.searchParams.get('call') || url.searchParams.get('room');
      if (q) return sanitizeRoomId(q);
      const pathMatch = url.pathname.match(/\/call\/([a-zA-Z0-9_-]+)/);
      if (pathMatch) return sanitizeRoomId(pathMatch[1]);
    } catch {
      // Not a full URL; treat as room code
    }
    return sanitizeRoomId(trimmed.replace(/^\/?call\//i, ''));
  }

  function showToast(message) {
    toastEl.textContent = message;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.add('hidden');
    }, 2200);
  }

  async function copyCallLink() {
    const url = getRoomUrl(currentRoomId);
    try {
      await navigator.clipboard.writeText(url);
      showToast('Call link copied!');
    } catch {
      shareLinkInput.select();
      document.execCommand('copy');
      showToast('Call link copied!');
    }
  }

  function formatTime(totalSeconds) {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    const hrs = Math.floor(mins / 60);
    const mm = String(mins % 60).padStart(2, '0');
    const ss = String(secs).padStart(2, '0');
    return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  function startCallTimer() {
    stopCallTimer();
    callSeconds = 0;
    callTimerEl.textContent = '00:00';
    callTimerEl.classList.remove('hidden');
    callTimerInterval = setInterval(() => {
      callSeconds += 1;
      callTimerEl.textContent = formatTime(callSeconds);
    }, 1000);
  }

  function stopCallTimer() {
    if (callTimerInterval) {
      clearInterval(callTimerInterval);
      callTimerInterval = null;
    }
    callTimerEl.classList.add('hidden');
  }

  function setStatus(text, state = 'waiting') {
    statusText.textContent = text;
    statusDot.className = `dot ${state}`;
  }

  // ==================== MEDIA ACCESS ====================
  async function acquireMedia(facingMode = 'user', deviceId = null) {
    const videoConstraint = deviceId
      ? {
          deviceId: { exact: deviceId },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 }
        }
      : {
          facingMode: { ideal: facingMode },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 }
        };

    const constraints = {
      video: videoConstraint,
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    };

    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    const vTrack = stream.getVideoTracks()[0];
    if (vTrack) {
      const settings = vTrack.getSettings();
      currentVideoDeviceId = settings.deviceId || null;
      if (settings.facingMode) {
        currentFacingMode = settings.facingMode;
      }
    }
    return stream;
  }

  function stopLocalStream() {
    if (localStream) {
      localStream.getTracks().forEach((t) => t.stop());
      localStream = null;
    }
  }

  // ==================== LOBBY FLOW ====================
  async function initLobby() {
    lobbyView.classList.remove('hidden');
    callView.classList.add('hidden');

    try {
      localStream = await acquireMedia('user');
      lobbyPreview.srcObject = localStream;
      lobbyPreviewPlaceholder.classList.add('hidden');
    } catch (err) {
      console.warn('Lobby camera preview failed:', err);
      lobbyPreviewPlaceholder.classList.remove('hidden');
      lobbyPreviewMessage.textContent =
        err.name === 'NotAllowedError'
          ? 'Allow camera & mic permissions to start a call'
          : 'Camera preview unavailable';
    }
  }

  createCallBtn.addEventListener('click', () => {
    const roomId = generateRoomId();
    history.pushState({}, '', getRoomUrl(roomId));
    lobbyView.classList.add('hidden');
    initCall(roomId);
  });

  joinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const roomId = parseRoomInput(joinInput.value);
    if (!roomId) {
      showToast('Enter a valid call link or code');
      return;
    }
    history.pushState({}, '', getRoomUrl(roomId));
    lobbyView.classList.add('hidden');
    initCall(roomId);
  });

  // ==================== CALL FLOW (PEERJS) ====================
  async function initCall(roomId) {
    currentRoomId = roomId;
    lobbyView.classList.add('hidden');
    callView.classList.remove('hidden');
    modalOverlay.classList.add('hidden');

    const fullLink = getRoomUrl(roomId);
    shareLinkInput.value = fullLink;

    if (navigator.share) {
      nativeShareBtn.classList.remove('hidden');
    }

    setStatus('Opening camera…', 'waiting');
    resetToWaitingLayout();

    // Open camera immediately if not already open from lobby
    if (!localStream || localStream.getTracks().every((t) => t.readyState === 'ended')) {
      try {
        localStream = await acquireMedia(currentFacingMode);
      } catch (err) {
        console.error('Camera/mic access error:', err);
        showModal(
          'Camera Access Needed',
          'Please allow camera and microphone access in your browser settings so the other person can see and hear you.',
          'Retry Camera',
          () => initCall(roomId),
          'Back to Home',
          () => {
            window.location.href = getHomeUrl();
          }
        );
        return;
      }
    }

    localVideo.srcObject = localStream;
    updateMirrorState();
    applyLocalMediaUI();

    connectToRoom(roomId);
  }

  function destroyPeer() {
    cleanupActiveCall();
    if (peer) {
      peer.destroy();
      peer = null;
    }
  }

  function connectToRoom(roomId) {
    destroyPeer();
    const hostPeerId = `${PEER_PREFIX}${roomId}`;
    setStatus('Connecting…', 'waiting');

    // First try claiming the room's host Peer ID.
    // If someone is already waiting there ('unavailable-id'), join as guest and call them!
    const hostAttempt = new Peer(hostPeerId, {
      debug: 1,
      config: ICE_CONFIG
    });

    peer = hostAttempt;

    hostAttempt.on('open', () => {
      isHost = true;
      setStatus('Waiting for someone…', 'waiting');
      waitingCard.classList.remove('hidden');
    });

    hostAttempt.on('connection', (conn) => {
      // Enforce strict 1-on-1: if already in a call, notify the 3rd caller
      if (activeCall && activeCall.open) {
        conn.on('open', () => {
          conn.send({ type: 'room-full' });
          setTimeout(() => conn.close(), 300);
        });
        return;
      }
      attachDataConnection(conn);
    });

    hostAttempt.on('call', (incomingCall) => {
      if (activeCall && activeCall.open) {
        incomingCall.close();
        return;
      }
      setStatus('Connecting…', 'waiting');
      waitingCard.classList.add('hidden');
      incomingCall.answer(localStream);
      attachMediaCall(incomingCall);
    });

    hostAttempt.on('error', (err) => {
      if (err.type === 'unavailable-id') {
        // Host is already in this room -> join as guest and call the host!
        hostAttempt.destroy();
        joinAsGuest(hostPeerId);
      } else if (err.type === 'network' || err.type === 'disconnected') {
        setStatus('Reconnecting…', 'waiting');
        if (peer && !peer.destroyed) {
          peer.reconnect();
        }
      } else {
        console.warn('PeerJS error:', err);
      }
    });
  }

  function joinAsGuest(hostPeerId) {
    isHost = false;
    setStatus('Joining call…', 'waiting');
    waitingCard.classList.add('hidden');

    const guestPeer = new Peer({
      debug: 1,
      config: ICE_CONFIG
    });
    peer = guestPeer;

    guestPeer.on('open', () => {
      // Open data channel for mute/camera-off/hangup sync
      const conn = guestPeer.connect(hostPeerId, { reliable: true });
      attachDataConnection(conn);

      // Start WebRTC media call with camera & mic open
      const call = guestPeer.call(hostPeerId, localStream);
      attachMediaCall(call);
    });

    guestPeer.on('error', (err) => {
      console.warn('Guest PeerJS error:', err);
      if (err.type === 'peer-unavailable') {
        // Host just left right before we dialed; become host instead!
        guestPeer.destroy();
        connectToRoom(currentRoomId);
      } else if (err.type === 'network' || err.type === 'disconnected') {
        setStatus('Reconnecting…', 'waiting');
      }
    });
  }

  function attachDataConnection(conn) {
    if (dataConn && dataConn !== conn) {
      dataConn.close();
    }
    dataConn = conn;

    conn.on('open', () => {
      emitLocalMediaState();
    });

    conn.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'media-state') {
        remoteMutedBadge.classList.toggle('hidden', msg.audioEnabled !== false);
        remoteCamOff.classList.toggle('hidden', msg.videoEnabled !== false);
      } else if (msg.type === 'hang-up') {
        handleRemoteLeft();
      } else if (msg.type === 'room-full') {
        destroyPeer();
        showModal(
          'Call is Full',
          'This 1-on-1 video call already has two participants.',
          'Start New Call',
          () => {
            const newId = generateRoomId();
            window.location.href = getRoomUrl(newId);
          },
          'Back to Home',
          () => {
            window.location.href = getHomeUrl();
          }
        );
      }
    });

    conn.on('close', () => {
      if (isConnected) {
        handleRemoteLeft();
      }
    });
  }

  function attachMediaCall(call) {
    cleanupActiveCall();
    activeCall = call;

    call.on('stream', (remoteStream) => {
      remoteVideo.srcObject = remoteStream;
      remoteVideo.classList.add('active');
      remoteVideo.play().catch(() => {});

      isConnected = true;
      setStatus('Connected', 'connected');
      enterConnectedLayout();
      if (!callTimerInterval) {
        startCallTimer();
      }
      scheduleHudHide();
      tuneVideoBitrate(call);
    });

    call.on('close', () => {
      if (isConnected) {
        handleRemoteLeft();
      }
    });

    call.on('error', (err) => {
      console.warn('Media call error:', err);
    });

    // Monitor underlying RTCPeerConnection ICE state for smoothness & recovery
    if (call.peerConnection) {
      call.peerConnection.addEventListener('iceconnectionstatechange', () => {
        if (!call.peerConnection) return;
        const state = call.peerConnection.iceConnectionState;
        if (state === 'connected' || state === 'completed') {
          setStatus('Connected', 'connected');
        } else if (state === 'disconnected') {
          setStatus('Reconnecting…', 'waiting');
        } else if (state === 'failed' || state === 'closed') {
          if (isConnected) {
            handleRemoteLeft();
          }
        }
      });
    }
  }

  function tuneVideoBitrate(call) {
    const pc = call && call.peerConnection;
    if (!pc) return;
    const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
    if (sender && sender.getParameters) {
      try {
        const params = sender.getParameters();
        if (!params.encodings || params.encodings.length === 0) {
          params.encodings = [{}];
        }
        params.encodings[0].maxBitrate = 1500000; // 1.5 Mbps cap for smooth 720p
        sender.setParameters(params).catch(() => {});
      } catch {
        // Ignore if browser restricts setParameters
      }
    }
  }

  function handleRemoteLeft() {
    showToast('The other person left the call');
    cleanupActiveCall();
    resetToWaitingLayout();

    // If we were the guest and the host left, reclaim the room ID so someone can rejoin the same link!
    if (!isHost) {
      connectToRoom(currentRoomId);
    } else {
      setStatus('Waiting for someone…', 'waiting');
    }
  }

  function cleanupActiveCall() {
    isConnected = false;
    stopCallTimer();

    if (activeCall) {
      activeCall.close();
      activeCall = null;
    }
    if (dataConn) {
      dataConn.close();
      dataConn = null;
    }

    remoteVideo.srcObject = null;
    remoteVideo.classList.remove('active');
    remoteCamOff.classList.add('hidden');
    remoteMutedBadge.classList.add('hidden');
  }

  function emitLocalMediaState() {
    if (dataConn && dataConn.open) {
      dataConn.send({
        type: 'media-state',
        audioEnabled,
        videoEnabled
      });
    }
  }

  // ==================== LAYOUT & PIP DRAGGING ====================
  function resetToWaitingLayout() {
    callView.classList.remove('hud-hidden');
    clearTimeout(hudHideTimer);
    waitingCard.classList.remove('hidden');

    localPip.classList.remove('pip-mode', 'dragging');
    localPip.classList.add('waiting-fullscreen');
    localPip.style.left = '';
    localPip.style.top = '';
  }

  function enterConnectedLayout() {
    waitingCard.classList.add('hidden');
    if (!localPip.classList.contains('pip-mode')) {
      localPip.classList.remove('waiting-fullscreen');
      localPip.classList.add('pip-mode');
      requestAnimationFrame(() => snapPipToCorner(pipCorner));
    }
  }

  function getPipCornerCoords(corner) {
    const padX = 16;
    const padTop = 76;
    const padBottom = 112;
    const w = localPip.offsetWidth || 136;
    const h = localPip.offsetHeight || 192;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const left = corner.endsWith('l') ? padX : Math.max(padX, vw - w - padX);
    const top = corner.startsWith('t') ? padTop : Math.max(padTop, vh - h - padBottom);
    return { left, top };
  }

  function snapPipToCorner(corner) {
    if (!localPip.classList.contains('pip-mode')) return;
    pipCorner = corner;
    const { left, top } = getPipCornerCoords(corner);
    localPip.style.left = `${left}px`;
    localPip.style.top = `${top}px`;
  }

  localPip.addEventListener('pointerdown', (e) => {
    if (!localPip.classList.contains('pip-mode')) return;
    isDraggingPip = true;
    localPip.classList.add('dragging');
    localPip.setPointerCapture(e.pointerId);
    const rect = localPip.getBoundingClientRect();
    dragOffsetX = e.clientX - rect.left;
    dragOffsetY = e.clientY - rect.top;
    e.stopPropagation();
  });

  localPip.addEventListener('pointermove', (e) => {
    if (!isDraggingPip) return;
    const w = localPip.offsetWidth;
    const h = localPip.offsetHeight;
    const x = Math.max(8, Math.min(window.innerWidth - w - 8, e.clientX - dragOffsetX));
    const y = Math.max(8, Math.min(window.innerHeight - h - 8, e.clientY - dragOffsetY));
    localPip.style.left = `${x}px`;
    localPip.style.top = `${y}px`;
  });

  function endPipDrag(e) {
    if (!isDraggingPip) return;
    isDraggingPip = false;
    localPip.classList.remove('dragging');
    if (e && localPip.hasPointerCapture(e.pointerId)) {
      localPip.releasePointerCapture(e.pointerId);
    }

    const rect = localPip.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const vertical = centerY < window.innerHeight / 2 ? 't' : 'b';
    const horizontal = centerX < window.innerWidth / 2 ? 'l' : 'r';
    snapPipToCorner(`${vertical}${horizontal}`);
  }

  localPip.addEventListener('pointerup', endPipDrag);
  localPip.addEventListener('pointercancel', endPipDrag);

  window.addEventListener('resize', () => {
    if (localPip.classList.contains('pip-mode')) {
      snapPipToCorner(pipCorner);
    }
  });

  // ==================== CALL CONTROLS ====================
  function updateMirrorState() {
    const shouldMirror = currentFacingMode !== 'environment';
    localVideo.classList.toggle('mirrored', shouldMirror);
  }

  function applyLocalMediaUI() {
    toggleCamBtn.classList.toggle('off', !videoEnabled);
    toggleCamBtn.querySelector('.icon-on').classList.toggle('hidden', !videoEnabled);
    toggleCamBtn.querySelector('.icon-off').classList.toggle('hidden', videoEnabled);
    localCamOff.classList.toggle('hidden', videoEnabled);

    toggleMicBtn.classList.toggle('off', !audioEnabled);
    toggleMicBtn.querySelector('.icon-on').classList.toggle('hidden', !audioEnabled);
    toggleMicBtn.querySelector('.icon-off').classList.toggle('hidden', audioEnabled);
    toggleMicBtn.querySelector('span').textContent = audioEnabled ? 'Mute' : 'Unmute';
  }

  toggleMicBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!localStream) return;
    audioEnabled = !audioEnabled;
    localStream.getAudioTracks().forEach((t) => {
      t.enabled = audioEnabled;
    });
    applyLocalMediaUI();
    emitLocalMediaState();
    scheduleHudHide();
  });

  toggleCamBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!localStream) return;
    videoEnabled = !videoEnabled;
    localStream.getVideoTracks().forEach((t) => {
      t.enabled = videoEnabled;
    });
    applyLocalMediaUI();
    emitLocalMediaState();
    scheduleHudHide();
  });

  flipCamBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (!localStream) return;

    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoDevices = devices.filter((d) => d.kind === 'videoinput');

      let newStream = null;
      if (videoDevices.length > 1 && currentVideoDeviceId) {
        const idx = videoDevices.findIndex((d) => d.deviceId === currentVideoDeviceId);
        const nextDevice = videoDevices[(idx + 1) % videoDevices.length];
        newStream = await acquireMedia(currentFacingMode, nextDevice.deviceId);
        const label = (nextDevice.label || '').toLowerCase();
        currentFacingMode = /back|rear|environment/.test(label) ? 'environment' : 'user';
      } else {
        const nextMode = currentFacingMode === 'user' ? 'environment' : 'user';
        newStream = await acquireMedia(nextMode);
        currentFacingMode = nextMode;
      }

      const newVideoTrack = newStream.getVideoTracks()[0];
      newStream.getAudioTracks().forEach((t) => t.stop());

      if (!newVideoTrack) return;
      newVideoTrack.enabled = videoEnabled;

      // Seamlessly replace track on active WebRTC connection
      if (activeCall && activeCall.peerConnection) {
        const videoSender = activeCall.peerConnection
          .getSenders()
          .find((s) => s.track && s.track.kind === 'video');
        if (videoSender) {
          await videoSender.replaceTrack(newVideoTrack);
        }
      }

      localStream.getVideoTracks().forEach((oldTrack) => {
        oldTrack.stop();
        localStream.removeTrack(oldTrack);
      });
      localStream.addTrack(newVideoTrack);
      localVideo.srcObject = localStream;
      updateMirrorState();
      showToast('Camera switched');
    } catch (err) {
      console.warn('Camera flip failed:', err);
      showToast('Only one camera available');
    }
    scheduleHudHide();
  });

  endCallBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (dataConn && dataConn.open) {
      dataConn.send({ type: 'hang-up' });
    }
    destroyPeer();
    stopLocalStream();

    showModal(
      'Call Ended',
      'Your video call has ended.',
      'Rejoin Call',
      () => {
        audioEnabled = true;
        videoEnabled = true;
        initCall(currentRoomId);
      },
      'Start New Call',
      () => {
        const newId = generateRoomId();
        window.location.href = getRoomUrl(newId);
      }
    );
  });

  copyLinkBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    copyCallLink();
  });

  topCopyBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    copyCallLink();
    scheduleHudHide();
  });

  nativeShareBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Join my video call',
          text: 'Join me on a 1-on-1 video call:',
          url: getRoomUrl(currentRoomId)
        });
      } catch {
        // User cancelled share sheet
      }
    }
  });

  window.addEventListener('beforeunload', () => {
    if (dataConn && dataConn.open) {
      dataConn.send({ type: 'hang-up' });
    }
    destroyPeer();
  });

  // ==================== HUD AUTO-HIDE ====================
  function showHud() {
    callView.classList.remove('hud-hidden');
    scheduleHudHide();
  }

  function scheduleHudHide() {
    clearTimeout(hudHideTimer);
    if (!isConnected || !modalOverlay.classList.contains('hidden')) return;
    hudHideTimer = setTimeout(() => {
      if (isConnected && !isDraggingPip) {
        callView.classList.add('hud-hidden');
      }
    }, 4000);
  }

  callView.addEventListener('click', () => {
    if (!isConnected) return;
    if (callView.classList.contains('hud-hidden')) {
      showHud();
    } else {
      callView.classList.add('hud-hidden');
      clearTimeout(hudHideTimer);
    }
  });

  // ==================== MODAL HELPER ====================
  function showModal(title, message, primaryLabel, onPrimary, secondaryLabel, onSecondary) {
    modalTitle.textContent = title;
    modalMessage.textContent = message;
    modalPrimaryBtn.textContent = primaryLabel;
    modalSecondaryBtn.textContent = secondaryLabel;
    modalPrimaryBtn.onclick = onPrimary;
    modalSecondaryBtn.onclick = onSecondary;
    modalOverlay.classList.remove('hidden');
    callView.classList.remove('hud-hidden');
  }

  // ==================== BOOTSTRAP ====================
  const initialRoomId = getRoomIdFromLocation();
  if (initialRoomId) {
    initCall(initialRoomId);
  } else {
    initLobby();
  }
})();
