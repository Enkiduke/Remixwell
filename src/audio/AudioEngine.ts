/**
 * Audio playback engine on top of the Web Audio API.
 *
 * Owns decoding, transport (play / pause / seek) and gain. It deliberately has no per-frame callback: the UI
 * samples `getCurrentTime()` from its own animation loop, so playback itself costs nothing between events.
 */
export class AudioEngine {
  private audioContext: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  /** Video clips' own sound (see Compositor); mixed beside the song, after the song's preview gain. */
  private clipBus: GainNode | null = null;
  private songMix = 1;
  private clipMix = 1;
  private originalBuffer: AudioBuffer | null = null;
  private previewBuffer: AudioBuffer | null = null;
  private sourceNode: AudioBufferSourceNode | null = null;
  private startTime = 0;
  private pauseOffset = 0;
  private playing = false;
  private masterVolume = 0.8;
  private previewGain = 1;
  private duration_ = 0;
  private endedCallback?: () => void;
  private playbackId = 0;
  private loadId = 0;

  /** Decodes and loads a file. Resolves with its duration, or null if a newer load superseded this one. */
  async loadFile(file: File): Promise<number | null> {
    this.stop();
    const loadId = ++this.loadId;
    const context = this.ensureContext();
    const decoded = await context.decodeAudioData(await file.arrayBuffer());
    if (loadId !== this.loadId) return null;
    this.originalBuffer = decoded;
    this.previewBuffer = null;
    this.duration_ = decoded.duration;
    this.pauseOffset = 0;
    return this.duration_;
  }

  play(): boolean {
    const buffer = this.activeBuffer;
    const context = this.audioContext;
    if (!context || !this.gainNode || !buffer || this.playing) return false;

    if (context.state === 'suspended') void context.resume();
    this.detachSource();
    if (this.pauseOffset >= buffer.duration) this.pauseOffset = 0;

    const source = context.createBufferSource();
    const playbackId = ++this.playbackId;
    source.buffer = buffer;
    source.connect(this.gainNode);
    this.sourceNode = source;

    const offset = Math.min(this.pauseOffset, buffer.duration);
    source.start(0, offset);
    this.startTime = context.currentTime - offset;
    this.playing = true;

    source.onended = () => {
      if (this.sourceNode !== source || this.playbackId !== playbackId) return;
      this.sourceNode = null;
      this.playing = false;
      this.pauseOffset = 0;
      this.endedCallback?.();
    };
    return true;
  }

  pause() {
    if (!this.playing || !this.audioContext) return;
    this.pauseOffset = this.getCurrentTime();
    this.detachSource();
    this.playing = false;
  }

  stop() {
    this.detachSource();
    this.playing = false;
    this.pauseOffset = 0;
  }

  seek(time: number) {
    const wasPlaying = this.playing;
    if (wasPlaying) {
      this.detachSource();
      this.playing = false;
    }
    this.pauseOffset = Math.max(0, Math.min(time, this.duration_));
    if (wasPlaying) this.play();
  }

  /** Swap the audible buffer (e.g. original vs mastered) without losing the playhead. Pass null to return to the original. */
  setPreviewBuffer(buffer: AudioBuffer | null) {
    const time = this.getCurrentTime();
    const wasPlaying = this.playing;
    this.detachSource();
    this.playing = false;
    this.previewBuffer = buffer;
    this.pauseOffset = Math.max(0, Math.min(time, this.duration_));
    if (wasPlaying) this.play();
  }

  /** Song vs clip audio levels (see mixGains). */
  setMix(song: number, clips: number) {
    if (song === this.songMix && clips === this.clipMix) return;
    this.songMix = song;
    this.clipMix = clips;
    this.applyGain();
  }

  /** The context and bus that clip audio plays into (created on first use). */
  clipOutput(): { context: AudioContext; bus: AudioNode } {
    const context = this.ensureContext();
    return { context, bus: this.clipBus! };
  }

  /** Lets audio start after a user gesture even when no song is playing (clip audio alone). */
  resume() {
    if (this.audioContext?.state === 'suspended') void this.audioContext.resume();
  }

  setPreviewGainDb(db: number) {
    this.previewGain = Math.pow(10, Math.max(-18, Math.min(18, db)) / 20);
    this.applyGain();
  }

  getCurrentTime(): number {
    if (!this.audioContext) return 0;
    if (!this.playing) return this.pauseOffset;
    return Math.max(0, Math.min(this.audioContext.currentTime - this.startTime, this.duration_));
  }

  set volume(value: number) {
    this.masterVolume = Math.max(0, Math.min(1, value));
    this.applyGain();
  }

  get volume() { return this.masterVolume; }
  get duration() { return this.duration_; }
  get isPlaying() { return this.playing; }
  get originalAudioBuffer() { return this.originalBuffer; }
  set onEnded(callback: () => void) { this.endedCallback = callback; }

  dispose() {
    this.stop();
    void this.audioContext?.close();
    this.audioContext = null;
    this.gainNode = null;
    this.clipBus = null;
  }

  private get activeBuffer() { return this.previewBuffer ?? this.originalBuffer; }

  private ensureContext(): AudioContext {
    if (!this.audioContext) {
      this.audioContext = new AudioContext();
      this.gainNode = this.audioContext.createGain();
      this.gainNode.gain.value = this.masterVolume * this.previewGain * this.songMix;
      this.gainNode.connect(this.audioContext.destination);
      this.clipBus = this.audioContext.createGain();
      this.clipBus.gain.value = this.masterVolume * this.clipMix;
      this.clipBus.connect(this.audioContext.destination);
    }
    return this.audioContext;
  }

  private applyGain() {
    if (!this.audioContext || !this.gainNode) return;
    // Ramp over a few milliseconds so dragging the volume slider doesn't click.
    this.gainNode.gain.setTargetAtTime(this.masterVolume * this.previewGain * this.songMix, this.audioContext.currentTime, 0.01);
    this.clipBus?.gain.setTargetAtTime(this.masterVolume * this.clipMix, this.audioContext.currentTime, 0.01);
  }

  private detachSource() {
    const source = this.sourceNode;
    this.sourceNode = null;
    this.playbackId++;
    if (!source) return;
    source.onended = null;
    try {
      source.stop();
    } catch {
      // A BufferSource can only be stopped once.
    }
    source.disconnect();
  }
}
