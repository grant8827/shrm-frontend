import { useRef, useState, useCallback, useEffect } from 'react';

interface UseWebRTCProps {
  sendMessage: (message: any) => void;
  onConnectionStateChange?: (state: RTCPeerConnectionState) => void;
  onError: (message: string) => void;
  isInitiatorRef?: React.MutableRefObject<boolean>;
  /** STUN/TURN servers issued by our backend when joining the session. */
  iceServersRef?: React.MutableRefObject<RTCIceServer[]>;
}

/** The SDP session id is unique to one RTCPeerConnection and never changes. */
const sdpSessionId = (sdp?: string): string | undefined => sdp?.match(/^o=\S+ (\S+)/m)?.[1];

interface UseWebRTCResult {
  remoteVideoRef: React.RefObject<HTMLVideoElement>;
  isRemoteVideoReady: boolean;
  isRemotePlaybackBlocked: boolean;
  initializePeerConnection: (localStream: MediaStream, isInitiator: boolean) => Promise<void>;
  createOffer: (isRestart?: boolean) => Promise<void>;
  handleOffer: (offer: RTCSessionDescriptionInit, localStream: MediaStream, yieldOnCollision?: boolean) => Promise<void>;
  handleAnswer: (answer: RTCSessionDescriptionInit) => Promise<void>;
  addIceCandidate: (candidate: RTCIceCandidateInit) => Promise<void>;
  closePeerConnection: () => void;
  connectionState: RTCPeerConnectionState;
  remoteStream: MediaStream | null;
}

export const useWebRTC = ({
  sendMessage,
  onConnectionStateChange,
  onError,
  isInitiatorRef: externalIsInitiatorRef,
  iceServersRef,
}: UseWebRTCProps): UseWebRTCResult => {
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  
  const [isRemoteVideoReady, setIsRemoteVideoReady] = useState(false);
  const [isRemotePlaybackBlocked, setIsRemotePlaybackBlocked] = useState(false);
  const [connectionState, setConnectionState] = useState<RTCPeerConnectionState>('new');
  
  const iceRestartAttemptsRef = useRef(0);
  const pendingIceCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const localStreamRef = useRef<MediaStream | null>(null);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      closePeerConnection();
    };
  }, []);

  const buildIceConfiguration = (): RTCConfiguration => {
    const configuredStunUrls = (import.meta.env.VITE_STUN_URLS as string | undefined)
      ?.split(',')
      .map((url) => url.trim())
      .filter(Boolean);

    const configuredTurnUrls = (import.meta.env.VITE_TURN_URLS as string | undefined)
      ?.split(',')
      .map((url) => url.trim())
      .filter(Boolean);

    const turnUsername = (import.meta.env.VITE_TURN_USERNAME as string | undefined)?.trim();
    const turnCredential = (import.meta.env.VITE_TURN_CREDENTIAL as string | undefined)?.trim();

    const stunUrls = configuredStunUrls && configuredStunUrls.length > 0
      ? configuredStunUrls
      : [
          'stun:stun.l.google.com:19302',
          'stun:stun1.l.google.com:19302',
          'stun:stun2.l.google.com:19302',
          'stun:stun.cloudflare.com:3478',
        ];

    const issuedServers = iceServersRef?.current ?? [];
    const hasIssuedTurn = issuedServers.some((server) =>
      [server.urls].flat().some((url) => url.startsWith('turn'))
    );
    const servers: RTCIceServer[] = hasIssuedTurn
      ? [...issuedServers]
      : stunUrls.map((url) => ({ urls: url }));

    const hasDedicatedTurn = hasIssuedTurn || Boolean(
      configuredTurnUrls && configuredTurnUrls.length > 0 && turnUsername && turnCredential
    );

    if (hasDedicatedTurn) {
      if (!hasIssuedTurn && configuredTurnUrls) {
        servers.push({
          urls: configuredTurnUrls,
          username: turnUsername,
          credential: turnCredential,
        });
      }
    } else {
      servers.push({
        urls: [
          'turn:openrelay.metered.ca:80?transport=tcp',
          'turn:openrelay.metered.ca:443?transport=tcp',
          'turn:openrelay.metered.ca:443?transport=udp',
          'turn:openrelay.metered.ca:3478?transport=udp',
          'turns:openrelay.metered.ca:443?transport=tcp',
        ],
        username: 'openrelayproject',
        credential: 'openrelayproject',
      });
    }

    const wantsRelay = (import.meta.env.VITE_WEBRTC_FORCE_RELAY as string | undefined) === 'true';
    const forceRelay = wantsRelay && hasDedicatedTurn;

    return {
      iceServers: servers,
      // One transport for audio and video, and no pre-gathering: each spare
      // candidate would hold a port open on our small relay.
      bundlePolicy: 'max-bundle',
      iceTransportPolicy: forceRelay ? 'relay' : 'all',
    };
  };

  const closePeerConnection = useCallback(() => {
    if (peerConnectionRef.current) {
      peerConnectionRef.current.ontrack = null;
      peerConnectionRef.current.onicecandidate = null;
      peerConnectionRef.current.onconnectionstatechange = null;
      peerConnectionRef.current.oniceconnectionstatechange = null;
      peerConnectionRef.current.close();
      peerConnectionRef.current = null;
    }
    
    // Candidates only make sense for the connection they were sent for.
    pendingIceCandidatesRef.current = [];
    remoteStreamRef.current = null;
    setRemoteStream(null);
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
    setIsRemoteVideoReady(false);
    setIsRemotePlaybackBlocked(false);
    setConnectionState('closed');
  }, []);

  const initializePeerConnection = useCallback(async (localStream: MediaStream, isInitiator: boolean) => {
    localStreamRef.current = localStream;
    if (peerConnectionRef.current) {
      console.warn('[useWebRTC] PeerConnection already exists, closing it.');
      closePeerConnection();
    }

    console.log('[useWebRTC] Initializing RTCPeerConnection');
    const pc = new RTCPeerConnection(buildIceConfiguration());
    peerConnectionRef.current = pc;
    iceRestartAttemptsRef.current = 0;
    setConnectionState('new');

    // Add local tracks
    localStream.getTracks().forEach((track) => {
      pc.addTrack(track, localStream);
    });

    // Handle ICE candidates
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        sendMessage({
          type: 'ice_candidate',
          candidate: event.candidate,
        });
      }
    };

    // Handle Connection State
    pc.onconnectionstatechange = () => {
      console.log('[useWebRTC] Connection state:', pc.connectionState);
      setConnectionState(pc.connectionState);
      if (onConnectionStateChange) {
        onConnectionStateChange(pc.connectionState);
      }

      if (pc.connectionState === 'failed') {
        if (iceRestartAttemptsRef.current < 3) {
          console.warn('[useWebRTC] Connection failed, attempting ICE restart...');
          iceRestartAttemptsRef.current++;
          const isInitiatorNow = externalIsInitiatorRef?.current ?? isInitiator;
          if (isInitiatorNow) {
            void (async () => {
              try {
                pc.restartIce();
                const offer = await pc.createOffer({ iceRestart: true });
                await pc.setLocalDescription(offer);
                sendMessage({ type: 'offer', offer });
              } catch (err: any) {
                console.error('[useWebRTC] ICE restart failed:', err.message);
              }
            })();
          }
        } else {
          onError('Connection failed and could not be restored.');
        }
      } else if (pc.connectionState === 'connected') {
        iceRestartAttemptsRef.current = 0;
      }
    };

    const playRemoteStream = () => {
      if (!remoteVideoRef.current || !remoteStreamRef.current) return;

      remoteVideoRef.current.muted = false;
      remoteVideoRef.current.volume = 1;

      const playPromise = remoteVideoRef.current.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            console.log('[useWebRTC] Remote stream playing');
            setIsRemotePlaybackBlocked(false);
          })
          .catch((err) => {
            console.warn('[useWebRTC] Autoplay issue:', err.message);
            setIsRemotePlaybackBlocked(true);

            // Some browsers block unmuted autoplay entirely. Keep video visible
            // while waiting for a user tap/click to unlock remote audio.
            if (remoteVideoRef.current) {
              remoteVideoRef.current.muted = true;
              void remoteVideoRef.current.play().catch((mutedPlayError) => {
                console.warn('[useWebRTC] Muted remote autoplay also failed:', mutedPlayError.message);
              });
            }

            const playAfterInteraction = () => {
              if (remoteVideoRef.current) {
                remoteVideoRef.current.muted = false;
                remoteVideoRef.current.volume = 1;
              }
              void remoteVideoRef.current?.play()
                .then(() => setIsRemotePlaybackBlocked(false))
                .catch(() => setIsRemotePlaybackBlocked(true));
              document.removeEventListener('click', playAfterInteraction);
              document.removeEventListener('touchend', playAfterInteraction);
            };

            document.addEventListener('click', playAfterInteraction, { once: true });
            document.addEventListener('touchend', playAfterInteraction, { once: true });
          });
      }
    };

    // Handle Remote Track - keep one stream so audio and video do not replace each other.
    let playAttemptTimeout: NodeJS.Timeout | null = null;

    pc.ontrack = (event) => {
      console.log('[useWebRTC] Received remote track:', event.track.kind, event.streams);
      
      const incomingStream = event.streams[0];
      let stream = remoteStreamRef.current;

      if (!stream) {
        stream = new MediaStream();
        remoteStreamRef.current = stream;
      }

      const incomingTracks = incomingStream?.getTracks() ?? [event.track];
      incomingTracks.forEach((track) => {
        if (!stream.getTracks().some((existingTrack) => existingTrack.id === track.id)) {
          stream.addTrack(track);
        }
      });

      if (!stream.getTracks().some((track) => track.id === event.track.id)) {
        stream.addTrack(event.track);
      }

      setRemoteStream(stream);
      setIsRemoteVideoReady(stream.getVideoTracks().some((track) => track.readyState === 'live'));

      if (remoteVideoRef.current) {
        if (remoteVideoRef.current.srcObject !== stream) {
          remoteVideoRef.current.srcObject = stream;
        }
      }

      // Debounce play() to allow both audio and video tracks to arrive
      if (playAttemptTimeout) {
        clearTimeout(playAttemptTimeout);
      }
      playAttemptTimeout = setTimeout(() => {
        playRemoteStream();
      }, 100);

      event.track.onended = () => {
        const activeStream = remoteStreamRef.current;
        if (!activeStream) return;

        const hasLiveVideo = activeStream.getVideoTracks().some((track) => track.readyState === 'live');
        setIsRemoteVideoReady(hasLiveVideo);
      };
    };

  }, [closePeerConnection, sendMessage, onConnectionStateChange, onError]);

  const createOffer = useCallback(async (isRestart = false) => {
    if (!peerConnectionRef.current) {
      console.error('[useWebRTC] Cannot create offer: PeerConnection is null');
      return;
    }
    try {
      console.log('[useWebRTC] Creating offer...');
      const offer = await peerConnectionRef.current.createOffer({ iceRestart: isRestart });
      await peerConnectionRef.current.setLocalDescription(offer);
      console.log('[useWebRTC] Offer created, sending to peer');
      sendMessage({
        type: 'offer',
        offer,
      });
    } catch (err: any) {
      console.error('[useWebRTC] Error creating offer:', err);
      onError('Failed to create connection offer.');
    }
  }, [sendMessage, onError]);

  const flushPendingCandidates = async (pc: RTCPeerConnection) => {
    const candidates = pendingIceCandidatesRef.current;
    pendingIceCandidatesRef.current = [];
    for (const candidate of candidates) {
      try {
        await pc.addIceCandidate(candidate);
      } catch (e) {
        console.error('[useWebRTC] Error adding pending candidate', e);
      }
    }
  };

  const handleOffer = useCallback(async (
    offer: RTCSessionDescriptionInit,
    localStream: MediaStream,
    yieldOnCollision = true,
  ) => {
    console.log('[useWebRTC] Handling offer from peer');
    const existing = peerConnectionRef.current;
    const collision = existing?.signalingState === 'have-local-offer';
    // Both sides offered at once (e.g. both reconnected): exactly one yields.
    if (collision && !yieldOnCollision) {
      console.log('[useWebRTC] Ignoring simultaneous offer; ours takes priority');
      return;
    }
    if (externalIsInitiatorRef) externalIsInitiatorRef.current = false;

    // An offer from a new connection on the other side cannot be applied to a
    // connection that was negotiated with their previous one.
    const previousId = sdpSessionId(existing?.remoteDescription?.sdp);
    const peerRestarted = previousId !== undefined && previousId !== sdpSessionId(offer.sdp);
    if (!existing || existing.connectionState === 'closed' || collision || peerRestarted) {
      await initializePeerConnection(localStream, false);
    }

    const pc = peerConnectionRef.current;
    if (!pc) {
      console.error('[useWebRTC] Failed to initialize peer connection');
      return;
    }

    try {
      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      sendMessage({
        type: 'answer',
        answer,
      });
      await flushPendingCandidates(pc);
    } catch (err: any) {
      // Replaced by a newer connection while negotiating; not a failure.
      if (peerConnectionRef.current !== pc) return;
      console.error('[useWebRTC] Error handling offer:', err);
      onError('Failed to handle connection offer.');
    }
  }, [initializePeerConnection, sendMessage, onError, externalIsInitiatorRef]);

  const handleAnswer = useCallback(async (answer: RTCSessionDescriptionInit) => {
    const pc = peerConnectionRef.current;
    if (!pc || pc.signalingState !== 'have-local-offer') {
      console.warn('[useWebRTC] Ignoring an answer we are not waiting for');
      return;
    }
    try {
      await pc.setRemoteDescription(new RTCSessionDescription(answer));
      await flushPendingCandidates(pc);
    } catch (err: any) {
      if (peerConnectionRef.current !== pc) return;
      console.error('[useWebRTC] Error handling answer:', err);
      onError('Failed to establish connection (answer error).');
    }
  }, [onError]);

  const addIceCandidate = useCallback(async (candidate: RTCIceCandidateInit) => {
    if (!peerConnectionRef.current || !peerConnectionRef.current.remoteDescription) {
      console.log('[useWebRTC] Buffering ICE candidate (no remote description)');
      pendingIceCandidatesRef.current.push(candidate);
      return;
    }
    try {
      console.log('[useWebRTC] Adding ICE candidate');
      await peerConnectionRef.current.addIceCandidate(candidate);
    } catch (err: any) {
       console.error('[useWebRTC] Error adding ICE candidate:', err);
    }
  }, []);

  return {
    remoteVideoRef,
    isRemoteVideoReady,
    isRemotePlaybackBlocked,
    initializePeerConnection,
    createOffer,
    handleOffer,
    handleAnswer,
    addIceCandidate,
    closePeerConnection,
    connectionState,
    remoteStream,
  };
};
