import type { MasteringEqPreset, MasteringPreset, MasteringSettings, MasteringTarget } from '../types';

type EqValues = Pick<MasteringSettings, 'eqLow' | 'eqLowMid' | 'eqMid' | 'eqHighMid' | 'eqHigh'>;
type PresetRecipe = Omit<MasteringSettings, 'enabled' | 'preset' | 'target' | 'levelMatchEnabled'>;

export const EQ_PRESETS: Record<MasteringEqPreset, EqValues> = {
  flat: { eqLow: 0, eqLowMid: 0, eqMid: 0, eqHighMid: 0, eqHigh: 0 },
  vocal: { eqLow: -2.5, eqLowMid: -1.5, eqMid: 2.5, eqHighMid: 3.5, eqHigh: 1.5 },
  bass: { eqLow: 4.5, eqLowMid: 2, eqMid: 0, eqHighMid: -1, eqHigh: -1.5 },
  bright: { eqLow: -1.5, eqLowMid: -0.5, eqMid: 1, eqHighMid: 3, eqHigh: 3.5 },
  warm: { eqLow: 2.5, eqLowMid: 1.5, eqMid: 0, eqHighMid: -1, eqHigh: -2 },
  aifix: { eqLow: 1, eqLowMid: -2.5, eqMid: 1, eqHighMid: -1.5, eqHigh: 2 },
  clarity: { eqLow: -2, eqLowMid: -1.5, eqMid: 0.5, eqHighMid: 3, eqHigh: 3 },
  fire: { eqLow: 3.5, eqLowMid: 0.5, eqMid: 2, eqHighMid: 1.5, eqHigh: 0.5 },
  smile: { eqLow: 3.5, eqLowMid: -0.5, eqMid: -0.5, eqHighMid: 2.5, eqHigh: 3 },
};

export const MASTERING_EQ_PRESET_LABELS: Record<MasteringEqPreset, string> = {
  flat: 'Flat',
  vocal: 'Vocal',
  bass: 'Bass',
  bright: 'Bright',
  warm: 'Warm',
  aifix: 'AI Cleanup',
  clarity: 'Clarity',
  fire: 'Fire Focus',
  smile: 'Smile Punch',
};

export const MASTERING_PRESET_LABELS: Record<MasteringPreset, { label: string; description: string }> = {
  streamingPolish: { label: 'Streaming Polish', description: 'Louder polish with obvious shine, punch, and controlled peaks.' },
  universalBalance: { label: 'Universal Balance', description: 'Full-track balancing with audible glue, width, and presence.' },
  cleanVocal: { label: 'Clean Vocal', description: 'Forward vocals, leaner mud, brighter presence, and tighter peaks.' },
  fireFocus: { label: 'Fire Focus', description: 'Aggressive low punch, midrange edge, and loud focused energy.' },
  clarityLift: { label: 'Clarity Lift', description: 'Bright, clean, and open with stronger top-end definition.' },
  warmAnalog: { label: 'Warm Analog', description: 'Thicker body, tape color, and louder analog-style glue.' },
  tapeGlow: { label: 'Tape Glow', description: 'Noticeable tape warmth, rounded body, and polished loudness.' },
  brightPop: { label: 'Bright Pop', description: 'Glossy pop brightness with punch and a more finished lift.' },
  spatialAir: { label: 'Spatial Air', description: 'Wider image, extra air, and polished centered low end.' },
  cinematicDrive: { label: 'Cinematic Drive', description: 'Big saturation, width, punch, and dramatic loudness.' },
  punchLift: { label: 'Punch Lift', description: 'Heavy smile curve, stronger transients, and loud modern impact.' },
  clubLowEnd: { label: 'Club Low End', description: 'Large tightened bass, mono low end, and DJ-style loudness.' },
  aiCleanup: { label: 'AI Cleanup', description: 'Stronger artifact smoothing, mud cleanup, air, and loudness.' },
  loudSafe: { label: 'Loud but Safe', description: 'Maximum loudness with true peak protection and extra control.' },
  natural: { label: 'Natural', description: 'Still musical, but louder and more polished than the old natural pass.' },
};

export const MASTERING_TARGET_LABELS: Record<MasteringTarget, { label: string; description: string; targetLufs: number; truePeakCeiling: number }> = {
  streaming: { label: 'Streaming', description: '-12 LUFS, polished online loudness.', targetLufs: -12, truePeakCeiling: -1 },
  loud: { label: 'Loud', description: '-9 LUFS with safe limiting.', targetLufs: -9, truePeakCeiling: -1 },
  youtubeSafe: { label: 'YouTube Safe', description: '-14 LUFS, clean online playback.', targetLufs: -14, truePeakCeiling: -1 },
  clubDj: { label: 'Club/DJ', description: '-9 LUFS with a little extra ceiling room.', targetLufs: -9, truePeakCeiling: -0.8 },
  preserveDynamics: { label: 'Preserve Dynamics', description: '-14 LUFS with a little more headroom.', targetLufs: -14, truePeakCeiling: -1.5 },
};

const BASE_RECIPE: PresetRecipe = {
  strength: 0.82,
  inputGain: 0,
  normalizeLoudness: true,
  targetLufs: MASTERING_TARGET_LABELS.streaming.targetLufs,
  truePeakLimit: true,
  truePeakCeiling: MASTERING_TARGET_LABELS.streaming.truePeakCeiling,
  cleanLowEnd: true,
  deharsh: true,
  stereoWidth: 100,
  centerBass: true,
  addAir: true,
  tapeWarmth: true,
  addPunch: true,
  glueCompression: true,
  cutMud: true,
  eqPreset: 'smile',
  ...EQ_PRESETS.smile,
};

const PRESET_RECIPES: Record<MasteringPreset, PresetRecipe> = {
  streamingPolish: {
    ...BASE_RECIPE,
    stereoWidth: 106,
    eqPreset: 'smile',
    ...EQ_PRESETS.smile,
  },
  universalBalance: {
    ...BASE_RECIPE,
    strength: 0.76,
    stereoWidth: 104,
    eqPreset: 'clarity',
    ...EQ_PRESETS.clarity,
  },
  cleanVocal: {
    ...BASE_RECIPE,
    strength: 0.82,
    stereoWidth: 96,
    tapeWarmth: false,
    cutMud: true,
    eqPreset: 'vocal',
    ...EQ_PRESETS.vocal,
  },
  fireFocus: {
    ...BASE_RECIPE,
    strength: 0.88,
    addAir: false,
    addPunch: true,
    glueCompression: true,
    stereoWidth: 106,
    eqPreset: 'fire',
    ...EQ_PRESETS.fire,
  },
  clarityLift: {
    ...BASE_RECIPE,
    strength: 0.78,
    cleanLowEnd: true,
    deharsh: true,
    tapeWarmth: false,
    addPunch: true,
    glueCompression: true,
    stereoWidth: 108,
    eqPreset: 'clarity',
    ...EQ_PRESETS.clarity,
  },
  warmAnalog: {
    ...BASE_RECIPE,
    strength: 0.84,
    addAir: false,
    tapeWarmth: true,
    addPunch: true,
    glueCompression: true,
    stereoWidth: 106,
    eqPreset: 'warm',
    ...EQ_PRESETS.warm,
  },
  tapeGlow: {
    ...BASE_RECIPE,
    strength: 0.82,
    addAir: false,
    tapeWarmth: true,
    addPunch: true,
    glueCompression: true,
    stereoWidth: 104,
    eqPreset: 'warm',
    ...EQ_PRESETS.warm,
  },
  brightPop: {
    ...BASE_RECIPE,
    strength: 0.84,
    addAir: true,
    tapeWarmth: false,
    addPunch: true,
    glueCompression: true,
    stereoWidth: 108,
    eqPreset: 'bright',
    ...EQ_PRESETS.bright,
  },
  spatialAir: {
    ...BASE_RECIPE,
    strength: 0.78,
    addAir: true,
    tapeWarmth: false,
    addPunch: true,
    glueCompression: true,
    centerBass: true,
    stereoWidth: 126,
    eqPreset: 'clarity',
    ...EQ_PRESETS.clarity,
  },
  cinematicDrive: {
    ...BASE_RECIPE,
    strength: 0.9,
    addAir: false,
    tapeWarmth: true,
    addPunch: true,
    glueCompression: true,
    stereoWidth: 116,
    eqPreset: 'warm',
    ...EQ_PRESETS.warm,
  },
  punchLift: {
    ...BASE_RECIPE,
    strength: 0.88,
    addAir: true,
    tapeWarmth: false,
    addPunch: true,
    glueCompression: true,
    stereoWidth: 108,
    eqPreset: 'smile',
    ...EQ_PRESETS.smile,
  },
  clubLowEnd: {
    ...BASE_RECIPE,
    strength: 0.9,
    targetLufs: MASTERING_TARGET_LABELS.clubDj.targetLufs,
    truePeakCeiling: MASTERING_TARGET_LABELS.clubDj.truePeakCeiling,
    cleanLowEnd: true,
    centerBass: true,
    addPunch: true,
    glueCompression: true,
    stereoWidth: 108,
    eqPreset: 'bass',
    ...EQ_PRESETS.bass,
  },
  aiCleanup: {
    ...BASE_RECIPE,
    strength: 0.82,
    deharsh: true,
    cleanLowEnd: true,
    cutMud: true,
    tapeWarmth: false,
    addAir: false,
    addPunch: true,
    glueCompression: true,
    stereoWidth: 102,
    eqPreset: 'aifix',
    ...EQ_PRESETS.aifix,
  },
  loudSafe: {
    ...BASE_RECIPE,
    strength: 0.9,
    targetLufs: MASTERING_TARGET_LABELS.loud.targetLufs,
    truePeakCeiling: MASTERING_TARGET_LABELS.loud.truePeakCeiling,
    truePeakLimit: true,
    glueCompression: true,
    addPunch: true,
    stereoWidth: 104,
    eqPreset: 'smile',
    ...EQ_PRESETS.smile,
  },
  natural: {
    ...BASE_RECIPE,
    strength: 0.6,
    targetLufs: MASTERING_TARGET_LABELS.preserveDynamics.targetLufs,
    truePeakCeiling: MASTERING_TARGET_LABELS.preserveDynamics.truePeakCeiling,
    deharsh: true,
    addAir: false,
    tapeWarmth: false,
    addPunch: true,
    glueCompression: true,
    cutMud: true,
    stereoWidth: 104,
    eqPreset: 'clarity',
    ...EQ_PRESETS.clarity,
  },
};

export const DEFAULT_MASTERING_SETTINGS = buildMasteringPreset('streamingPolish');

export function buildMasteringPreset(
  preset: MasteringPreset,
  options: { enabled?: boolean; target?: MasteringTarget; levelMatchEnabled?: boolean } = {}
): MasteringSettings {
  const target = options.target ?? targetForPreset(preset);
  return {
    ...PRESET_RECIPES[preset],
    ...targetPatch(target),
    enabled: options.enabled ?? false,
    preset,
    target,
    levelMatchEnabled: options.levelMatchEnabled ?? false,
  };
}

export function applyMasteringTarget(settings: MasteringSettings, target: MasteringTarget): MasteringSettings {
  return {
    ...settings,
    target,
    ...targetPatch(target),
  };
}

export function applyMasteringEqPreset(settings: MasteringSettings, eqPreset: MasteringEqPreset): MasteringSettings {
  return {
    ...settings,
    eqPreset,
    ...EQ_PRESETS[eqPreset],
  };
}

export function toWorkerSettings(settings: MasteringSettings): MasteringSettings {
  const strength = Math.max(0, Math.min(1, settings.strength));
  return {
    ...settings,
    inputGain: settings.inputGain,
    stereoWidth: 100 + (settings.stereoWidth - 100) * strength,
    eqLow: settings.eqLow * strength,
    eqLowMid: settings.eqLowMid * strength,
    eqMid: settings.eqMid * strength,
    eqHighMid: settings.eqHighMid * strength,
    eqHigh: settings.eqHigh * strength,
  };
}

function targetPatch(target: MasteringTarget): Pick<MasteringSettings, 'targetLufs' | 'truePeakCeiling' | 'normalizeLoudness' | 'truePeakLimit'> {
  const targetInfo = MASTERING_TARGET_LABELS[target];
  return {
    targetLufs: targetInfo.targetLufs,
    truePeakCeiling: targetInfo.truePeakCeiling,
    normalizeLoudness: true,
    truePeakLimit: true,
  };
}

function targetForPreset(preset: MasteringPreset): MasteringTarget {
  if (preset === 'clubLowEnd') return 'clubDj';
  if (preset === 'fireFocus' || preset === 'punchLift' || preset === 'cinematicDrive') return 'loud';
  if (preset === 'loudSafe') return 'loud';
  if (preset === 'natural') return 'preserveDynamics';
  return 'streaming';
}
