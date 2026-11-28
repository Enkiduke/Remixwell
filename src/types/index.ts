// Lyrics

export interface CharTiming {
  char: string;
  startTime: number;
  endTime: number;
}

export interface LyricLine {
  id: number;
  startTime: number;
  endTime: number;
  text: string;
  chars?: CharTiming[];
}

export interface LyricsData {
  title?: string;
  artist?: string;
  lines: LyricLine[];
  sections?: DetectedSection[];
}
export interface DetectedSection {
  id: string;
  label: string;
  startTime: number;
  endTime: number;
  source: 'lrc' | 'audio' | 'manual';
  confidence: number;
}

// Audio

// Mastering

export type MasteringPreset =
  | 'streamingPolish'
  | 'universalBalance'
  | 'cleanVocal'
  | 'fireFocus'
  | 'clarityLift'
  | 'warmAnalog'
  | 'tapeGlow'
  | 'brightPop'
  | 'spatialAir'
  | 'cinematicDrive'
  | 'punchLift'
  | 'clubLowEnd'
  | 'aiCleanup'
  | 'loudSafe'
  | 'natural';
export type MasteringTarget = 'streaming' | 'loud' | 'youtubeSafe' | 'clubDj' | 'preserveDynamics';
export type MasteringPreviewMode = 'original' | 'mastered';
export type MasteringEqPreset = 'flat' | 'vocal' | 'bass' | 'bright' | 'warm' | 'aifix' | 'clarity' | 'fire' | 'smile';

export interface MasteringSettings {
  enabled: boolean;
  preset: MasteringPreset;
  target: MasteringTarget;
  strength: number;
  levelMatchEnabled: boolean;
  inputGain: number;
  normalizeLoudness: boolean;
  targetLufs: number;
  truePeakLimit: boolean;
  truePeakCeiling: number;
  cleanLowEnd: boolean;
  deharsh: boolean;
  stereoWidth: number;
  centerBass: boolean;
  addAir: boolean;
  tapeWarmth: boolean;
  addPunch: boolean;
  glueCompression: boolean;
  cutMud: boolean;
  eqPreset: MasteringEqPreset;
  eqLow: number;
  eqLowMid: number;
  eqMid: number;
  eqHighMid: number;
  eqHigh: number;
}

export interface MasteringAnalysis {
  inputLufs: number | null;
  inputTruePeak: number | null;
  outputLufs: number | null;
  sampleRate: number | null;
  channels: number | null;
  spectralBalance: 'dark' | 'balanced' | 'bright' | null;
  lowEndEnergy: number | null;
  lowMidEnergy: number | null;
  highEndEnergy: number | null;
  roughDynamicRange: number | null;
  stereoWidthEstimate: number | null;
  clippingRisk: number | null;
}

export interface MasteringRenderState {
  status: 'idle' | 'analyzing' | 'stale' | 'rendering' | 'ready' | 'error';
  progress: number;
  message: string;
  error?: string;
}

export interface AudioFeatureFrame {
  spectrum: Uint8Array;
  waveform: Uint8Array;
  bass: number;
  mid: number;
  high: number;
  rms: number;
  centroid: number;
  onset: number;
  beatPulse: number;
  stereoBalance: number;
  stereoCorrelation: number;
}

export interface AudioFeatureSet {
  rate: number;
  duration: number;
  frames: AudioFeatureFrame[];
}

/**
 * Flat binary form of an AudioFeatureSet: per-frame spectra and waveforms concatenated, plus nine scalar features
 * per frame. Cheap to transfer between threads and processes.
 */
export interface PackedAudioFeatures {
  rate: number;
  duration: number;
  frameCount: number;
  spectrum: Uint8Array;
  waveform: Uint8Array;
  scalars: Float64Array;
}

/** JSON-safe PackedAudioFeatures (binary parts base64-encoded); this is what Remotion receives as input props. */
export interface EncodedAudioFeatures {
  rate: number;
  duration: number;
  frameCount: number;
  spectrum: string;
  waveform: string;
  scalars: string;
}

export type LyricTheme = 'dreamy' | 'cream' | 'neon';
export type LyricHighlightMode = 'off' | 'letter' | 'word' | 'line' | 'underline' | 'background' | 'glow';
export type LyricDisplayMode = 'single' | 'threeLine' | 'stacked' | 'paragraph' | 'typewriter' | 'floating' | 'caption' | 'poster';
export type TextTransformMode = 'none' | 'uppercase' | 'lowercase' | 'title';
export type TextFillMode = 'solid' | 'gradient' | 'shine';
export type TextBlendMode = 'source-over' | 'screen' | 'lighter' | 'multiply' | 'overlay';
export type TextHighlightStyle = 'karaoke' | 'pop' | 'neonFlash' | 'handwritten' | 'bounce' | 'pulse' | 'shake' | 'blurIn' | 'scatter' | 'fadeTrail' | 'chromatic';

export interface LyricStyle {
  theme: LyricTheme;
  displayMode: LyricDisplayMode;
  highlightMode: LyricHighlightMode;
  highlightStyle: TextHighlightStyle;
  typography: {
    fontFamily: string;
    fontSize: number;
    fontWeight: number;
    italic: boolean;
    transform: TextTransformMode;
    letterSpacing: number;
    wordSpacing: number;
    lineHeight: number;
    align: CanvasTextAlign;
    maxWidth: number;
  };
  fill: {
    mode: TextFillMode;
    color: string;
    secondaryColor: string;
    opacity: number;
    blendMode: TextBlendMode;
  };
  highlight: {
    color: string;
    secondaryColor: string;
    backgroundColor: string;
    underlineColor: string;
    opacity: number;
  };
  stroke: {
    enabled: boolean;
    color: string;
    width: number;
  };
  shadow: {
    enabled: boolean;
    color: string;
    blur: number;
    offsetX: number;
    offsetY: number;
  };
  glow: {
    enabled: boolean;
    color: string;
    size: number;
  };
  motion: {
    intensity: number;
    breath: number;
    float: number;
    bounce: number;
    pulse: number;
    shake: number;
    blurIn: number;
    scatter: number;
    fadeTrail: number;
    chromaticSplit: number;
  };
  layout: {
    position: 'center' | 'top' | 'bottom' | 'custom';
    anchorX: number;
    anchorY: number;
    offsetX: number;
    offsetY: number;
    safeMargin: number;
    rotation: number;
    wrapWidth: number;
    previousNextOpacity: number;
    backgroundPanel: boolean;
    panelColor: string;
    panelOpacity: number;
    panelRadius: number;
  };
  // Legacy fields kept for older saved configs.
  fontFamily?: string;
  fontSize?: number;
  color?: string;
  highlightColor?: string;
  strokeColor?: string;
  strokeWidth?: number;
  glowColor?: string;
  glowSize?: number;
  animation?: string;
  position?: 'center' | 'top' | 'bottom';
  lineHeight?: number;
  letterSpacing?: number;
  shakeIntensity?: number;
}
