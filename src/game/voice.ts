import type { GameNetworkClient } from './network';

export class VoiceChatManager {
  private localStream: MediaStream | null = null;
  private peers = new Map<string, RTCPeerConnection>();
  private audioElements = new Map<string, HTMLAudioElement>();
  private analyser: AnalyserNode | null = null;
  private audioCtx: AudioContext | null = null;
  private meterTimer: number | null = null;
  private isSpeaking = false;
  public active = false;
  public muted = false;
  public error: string | null = null;
  private net: GameNetworkClient;
  private onChange?: () => void;

  constructor(net: GameNetworkClient, onChange?: () => void) {
    this.net = net;
    this.onChange = onChange;
  }

  get peerCount(): number {
    return this.peers.size;
  }

  async enable(): Promise<boolean> {
    if (this.localStream) {
      this.active = true;
      this.onChange?.();
      return true;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      this.error = 'Microphone API unavailable in this browser.';
      this.onChange?.();
      return false;
    }
    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      this.active = true;
      this.error = null;
      this.setupLevelMeter(this.localStream);
      this.applyMuteState();
      this.onChange?.();
      return true;
    } catch {
      this.error = 'Microphone permission denied.';
      this.active = false;
      this.onChange?.();
      return false;
    }
  }

  disable() {
    if (this.meterTimer !== null) {
      window.clearInterval(this.meterTimer);
      this.meterTimer = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
    if (this.localStream) {
      for (const track of this.localStream.getTracks()) track.stop();
      this.localStream = null;
    }
    for (const [id, pc] of this.peers.entries()) {
      pc.close();
      this.peers.delete(id);
    }
    for (const el of this.audioElements.values()) {
      el.srcObject = null;
      el.remove();
    }
    this.audioElements.clear();
    if (this.isSpeaking) {
      this.isSpeaking = false;
      this.net.sendVoiceSpeaking(false);
    }
    this.active = false;
    this.onChange?.();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.applyMuteState();
    this.onChange?.();
  }

  private applyMuteState() {
    if (!this.localStream) return;
    for (const track of this.localStream.getAudioTracks()) {
      track.enabled = !this.muted;
    }
  }

  private setupLevelMeter(stream: MediaStream) {
    try {
      const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AudioCtor();
      const source = this.audioCtx.createMediaStreamSource(stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 256;
      source.connect(this.analyser);
      const data = new Uint8Array(this.analyser.frequencyBinCount);
      this.meterTimer = window.setInterval(() => {
        if (!this.analyser || this.muted) {
          if (this.isSpeaking) {
            this.isSpeaking = false;
            this.net.sendVoiceSpeaking(false);
          }
          return;
        }
        this.analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        const speakingNow = avg > 24;
        if (speakingNow !== this.isSpeaking) {
          this.isSpeaking = speakingNow;
          this.net.sendVoiceSpeaking(speakingNow);
        }
      }, 150);
    } catch {
      // Optional visual meter
    }
  }

  private createPeerConnection(peerId: string): RTCPeerConnection {
    const existing = this.peers.get(peerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }
    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.net.sendVoiceSignal(peerId, { type: 'ice', candidate: ev.candidate });
      }
    };
    pc.ontrack = (ev) => {
      const [remoteStream] = ev.streams;
      if (!remoteStream) return;
      let el = this.audioElements.get(peerId);
      if (!el) {
        el = document.createElement('audio');
        el.autoplay = true;
        document.body.appendChild(el);
        this.audioElements.set(peerId, el);
      }
      el.srcObject = remoteStream;
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.removePeer(peerId);
      }
    };
    this.peers.set(peerId, pc);
    this.onChange?.();
    return pc;
  }

  async callPeer(peerId: string) {
    if (!this.active || !this.localStream) return;
    const pc = this.createPeerConnection(peerId);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this.net.sendVoiceSignal(peerId, { type: 'offer', sdp: offer });
  }

  async handleSignal(fromId: string, rawSignal: unknown) {
    if (!rawSignal || typeof rawSignal !== 'object') return;
    const signal = rawSignal as {
      type?: string;
      sdp?: RTCSessionDescriptionInit;
      candidate?: RTCIceCandidateInit;
    };
    if (!this.active) {
      const ok = await this.enable();
      if (!ok) return;
    }
    const pc = this.createPeerConnection(fromId);
    if (signal.type === 'offer' && signal.sdp) {
      await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this.net.sendVoiceSignal(fromId, { type: 'answer', sdp: answer });
    } else if (signal.type === 'answer' && signal.sdp) {
      await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
    } else if (signal.type === 'ice' && signal.candidate) {
      await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
    }
  }

  removePeer(peerId: string) {
    const pc = this.peers.get(peerId);
    if (pc) {
      pc.close();
      this.peers.delete(peerId);
    }
    const el = this.audioElements.get(peerId);
    if (el) {
      el.srcObject = null;
      el.remove();
      this.audioElements.delete(peerId);
    }
    this.onChange?.();
  }
}
