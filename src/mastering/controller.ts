import { create } from 'zustand';
import { player } from '../player/player';
import type { MasteringAnalysis, MasteringPreviewMode, MasteringRenderState, MasteringSettings } from '../types';
import { MasteringService } from './MasteringService';
import { DEFAULT_MASTERING_SETTINGS } from './presets';
import { encodeWavBlob } from './wav';

const EMPTY_ANALYSIS: MasteringAnalysis = {
  inputLufs: null, inputTruePeak: null, outputLufs: null, sampleRate: null, channels: null, spectralBalance: null,
  lowEndEnergy: null, lowMidEnergy: null, highEndEnergy: null, roughDynamicRange: null, stereoWidthEstimate: null, clippingRisk: null,
};

interface MasteringState {
  settings: MasteringSettings;
  renderState: MasteringRenderState;
  analysis: MasteringAnalysis;
  masteredBuffer: AudioBuffer | null;
  previewMode: MasteringPreviewMode;
}

/** Mastering workflow state, shared by the Audio panel, the player and export. */
export const useMastering = create<MasteringState>(() => ({
  settings: DEFAULT_MASTERING_SETTINGS,
  renderState: { status: 'idle', progress: 0, message: 'Add a song to master it.' },
  analysis: EMPTY_ANALYSIS,
  masteredBuffer: null,
  previewMode: 'original',
}));

let service: MasteringService | null = null;
const getService = () => (service ??= new MasteringService());
let renderRequest = 0;
let loadRequest = 0;

/** Gain that makes the mastered preview as loud as the original, so A/B compares tone rather than volume. */
function previewGainDb(state: MasteringState): number {
  const { settings, analysis, previewMode } = state;
  if (!settings.levelMatchEnabled || previewMode !== 'mastered' || analysis.inputLufs === null || analysis.outputLufs === null) return 0;
  return Math.max(-12, Math.min(12, analysis.inputLufs - analysis.outputLufs));
}

function applyPreview() {
  const state = useMastering.getState();
  const buffer = state.previewMode === 'mastered' ? state.masteredBuffer : null;
  player.audio.setPreviewBuffer(buffer);
  player.audio.setPreviewGainDb(previewGainDb(state));
  const audible = buffer ?? player.audio.originalAudioBuffer;
  if (audible) void player.analyze(audible);
}

/** Drops any rendered master and abandons a render in flight. */
function invalidateMaster() {
  renderRequest++;
  if (useMastering.getState().renderState.status === 'rendering') service?.cancel();
  useMastering.setState((s) => ({ masteredBuffer: null, previewMode: 'original', analysis: { ...s.analysis, outputLufs: null } }));
  applyPreview();
}

/** Call when a new song is loaded (or removed). Measures loudness and tone in the background. */
export async function songLoaded(buffer: AudioBuffer | null) {
  const request = ++loadRequest;
  invalidateMaster();
  if (!buffer) {
    useMastering.setState({ analysis: EMPTY_ANALYSIS, renderState: { status: 'idle', progress: 0, message: 'Add a song to master it.' } });
    return;
  }
  useMastering.setState({ analysis: EMPTY_ANALYSIS, renderState: { status: 'analyzing', progress: 0.1, message: 'Measuring the song…' } });
  try {
    const analysis = await getService().analyze(buffer);
    if (request !== loadRequest) return;
    useMastering.setState({ analysis, renderState: { status: 'idle', progress: 0, message: 'Ready to master.' } });
  } catch (error) {
    if (request !== loadRequest) return;
    console.error('Mastering analysis failed', error);
    useMastering.setState({ renderState: { status: 'error', progress: 0, message: 'Could not measure the song. You can still master it.' } });
  }
}

export async function renderMaster() {
  const original = player.audio.originalAudioBuffer;
  if (!original) return;
  const request = ++renderRequest;
  const current = () => request === renderRequest;
  useMastering.setState({ renderState: { status: 'rendering', progress: 0.05, message: 'Mastering…' } });
  try {
    const result = await getService().render(original, useMastering.getState().settings, (progress, message) => {
      if (current()) useMastering.setState({ renderState: { status: 'rendering', progress, message } });
    });
    if (!current()) return;
    useMastering.setState((s) => ({
      masteredBuffer: result.audioBuffer,
      analysis: { ...s.analysis, outputLufs: result.outputLufs },
      renderState: { status: 'ready', progress: 1, message: 'Master ready. You are hearing the mastered version.' },
      previewMode: 'mastered',
    }));
    applyPreview();
  } catch (error) {
    if (!current()) return;
    const message = (error as Error).message || 'Mastering failed.';
    useMastering.setState({ masteredBuffer: null, previewMode: 'original', renderState: { status: 'error', progress: 0, message, error: message } });
    applyPreview();
  }
}

export function changeSettings(next: MasteringSettings) {
  const previous = useMastering.getState().settings;
  useMastering.setState({ settings: next });
  // Level match only changes playback gain; anything else makes the rendered master out of date.
  if (JSON.stringify({ ...previous, levelMatchEnabled: next.levelMatchEnabled }) === JSON.stringify(next)) {
    player.audio.setPreviewGainDb(previewGainDb(useMastering.getState()));
    return;
  }
  if (useMastering.getState().masteredBuffer || useMastering.getState().renderState.status === 'rendering') {
    invalidateMaster();
    useMastering.setState({ renderState: { status: 'stale', progress: 0, message: 'Settings changed. Master again to hear them.' } });
  }
}

export function setPreviewMode(mode: MasteringPreviewMode) {
  const state = useMastering.getState();
  if (mode === state.previewMode || (mode === 'mastered' && !state.masteredBuffer)) return;
  useMastering.setState({ previewMode: mode });
  applyPreview();
}

/** The audio an export should use: the master when one is ready, otherwise the original. */
export function exportAudioBuffer(): AudioBuffer | null {
  const { masteredBuffer, renderState } = useMastering.getState();
  if (masteredBuffer && renderState.status === 'ready') return masteredBuffer;
  return player.audio.originalAudioBuffer;
}

export async function downloadMasteredWav(name: string) {
  const buffer = useMastering.getState().masteredBuffer;
  if (!buffer) return;
  const blob = await encodeWavBlob(buffer, { bitDepth: 24 });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name || 'song'} (mastered).wav`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
