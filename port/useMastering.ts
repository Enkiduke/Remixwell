import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { AudioEngine } from '../audio/AudioEngine';
import { analyzeAudioBuffer } from '../audio/analysisClient';
import { MasteringService } from '../mastering/MasteringService';
import { DEFAULT_MASTERING_SETTINGS } from '../mastering/presets';
import type {
  AudioFeatureSet,
  MasteringAnalysis,
  MasteringPreviewMode,
  MasteringRenderState,
  MasteringSettings,
} from '../types';
import { useLatest } from './useLatest';

const EMPTY_ANALYSIS: MasteringAnalysis = {
  inputLufs: null,
  inputTruePeak: null,
  outputLufs: null,
  sampleRate: null,
  channels: null,
  spectralBalance: null,
  lowEndEnergy: null,
  lowMidEnergy: null,
  highEndEnergy: null,
  roughDynamicRange: null,
  stereoWidthEstimate: null,
  clippingRisk: null,
};

const INITIAL_RENDER_STATE: MasteringRenderState = { status: 'idle', progress: 0, message: 'Load audio to master.' };

/** Gain that makes the mastered preview match the original's loudness, so A/B compares tone rather than volume. */
function previewMatchGainDb(settings: MasteringSettings, analysis: MasteringAnalysis, mode: MasteringPreviewMode): number {
  if (!settings.levelMatchEnabled || mode !== 'mastered' || analysis.inputLufs === null || analysis.outputLufs === null) return 0;
  return Math.max(-12, Math.min(12, analysis.inputLufs - analysis.outputLufs));
}

/** Level matching only changes playback gain, so it must not invalidate an already rendered master. */
function isOnlyLevelMatchChange(previous: MasteringSettings, next: MasteringSettings): boolean {
  return JSON.stringify({ ...previous, levelMatchEnabled: next.levelMatchEnabled }) === JSON.stringify(next);
}

export interface ExportAudio {
  buffer: AudioBuffer;
  mode: MasteringPreviewMode;
  /** Visual features for this audio, if already computed. */
  features: AudioFeatureSet | undefined;
}

interface Options {
  engineRef: RefObject<AudioEngine | null>;
  /** Stops playback and rewinds; called whenever the audible buffer changes. */
  resetPlayer: () => void;
}

/**
 * Mastering workflow state: analysis of the loaded track, rendering a master off-thread, A/B preview and the
 * audio-reactive features for whichever version is currently audible.
 */
export function useMastering({ engineRef, resetPlayer }: Options) {
  const [settings, setSettings] = useState<MasteringSettings>(DEFAULT_MASTERING_SETTINGS);
  const [renderState, setRenderState] = useState<MasteringRenderState>(INITIAL_RENDER_STATE);
  const [analysis, setAnalysis] = useState<MasteringAnalysis>(EMPTY_ANALYSIS);
  const [masteredBuffer, setMasteredBuffer] = useState<AudioBuffer | null>(null);
  const [previewMode, setPreviewMode] = useState<MasteringPreviewMode>('original');
  /** Features driving the preview visuals: those of the original or the mastered audio, matching what is audible. */
  const [audioFeatures, setAudioFeatures] = useState<AudioFeatureSet>();

  const serviceRef = useRef<MasteringService | null>(null);
  const originalFeaturesRef = useRef<AudioFeatureSet | undefined>(undefined);
  const masteredFeaturesRef = useRef<AudioFeatureSet | undefined>(undefined);
  const renderRequestRef = useRef(0);
  const loadAbortRef = useRef<AbortController | null>(null);
  const latest = useLatest({ settings, renderState, analysis, masteredBuffer, previewMode });

  useEffect(() => {
    const service = new MasteringService();
    serviceRef.current = service;
    return () => {
      loadAbortRef.current?.abort();
      service.dispose();
      serviceRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.setPreviewGainDb(previewMatchGainDb(settings, analysis, previewMode));
  }, [engineRef, settings, analysis, previewMode]);

  const returnToOriginal = useCallback(() => {
    setPreviewMode('original');
    setAudioFeatures(originalFeaturesRef.current);
    engineRef.current?.setPreviewBuffer(null);
    engineRef.current?.setPreviewGainDb(0);
  }, [engineRef]);

  /** Drops any master and abandons a render in flight; nothing rendered with old settings may be accepted later. */
  const invalidateMaster = useCallback(() => {
    renderRequestRef.current++;
    if (latest.current.renderState.status === 'rendering') serviceRef.current?.cancel();
    setMasteredBuffer(null);
    masteredFeaturesRef.current = undefined;
    setAnalysis((current) => ({ ...current, outputLufs: null }));
  }, [latest]);

  /** Call after a new file has been decoded: resets mastering state and analyses the track in the background. */
  const analyzeLoaded = useCallback(async (buffer: AudioBuffer) => {
    loadAbortRef.current?.abort();
    const abort = new AbortController();
    loadAbortRef.current = abort;
    invalidateMaster();
    serviceRef.current?.cancel();

    originalFeaturesRef.current = undefined;
    setAudioFeatures(undefined);
    setPreviewMode('original');
    setAnalysis(EMPTY_ANALYSIS);
    setRenderState({ status: 'analyzing', progress: 0.1, message: 'Analyzing audio.' });

    const service = serviceRef.current;
    if (!service) return;
    try {
      const [masteringAnalysis, features] = await Promise.all([
        service.analyze(buffer),
        analyzeAudioBuffer(buffer, 60, undefined, abort.signal),
      ]);
      if (abort.signal.aborted) return;
      originalFeaturesRef.current = features;
      setAudioFeatures(features);
      setAnalysis(masteringAnalysis);
      setRenderState({ status: 'idle', progress: 0, message: 'Ready to render master.' });
    } catch (error) {
      if (abort.signal.aborted) return;
      console.error('Mastering analysis failed:', error);
      setRenderState({ status: 'error', progress: 0, message: 'Mastering analysis failed. You can still render with manual settings.' });
    }
  }, [invalidateMaster]);

  const reportLoadFailure = useCallback(() => {
    setRenderState({ status: 'error', progress: 0, message: 'Audio failed to load.' });
  }, []);

  const render = useCallback(async () => {
    const original = engineRef.current?.originalAudioBuffer;
    const service = serviceRef.current;
    if (!original || !service) return;

    const requestId = ++renderRequestRef.current;
    const isCurrent = () => renderRequestRef.current === requestId;
    setRenderState({ status: 'rendering', progress: 0.05, message: 'Rendering master' });

    try {
      const result = await service.render(original, latest.current.settings, (progress, message) => {
        if (isCurrent()) setRenderState({ status: 'rendering', progress, message });
      });
      if (!isCurrent()) return;

      setRenderState({ status: 'rendering', progress: 0.98, message: 'Analyzing mastered audio' });
      const features = await analyzeAudioBuffer(result.audioBuffer);
      if (!isCurrent()) return;

      masteredFeaturesRef.current = features;
      setMasteredBuffer(result.audioBuffer);
      setAnalysis((current) => ({ ...current, outputLufs: result.outputLufs }));
      setRenderState({ status: 'ready', progress: 1, message: 'Mastered audio ready.' });
      if (latest.current.previewMode === 'mastered') {
        setAudioFeatures(features);
        engineRef.current?.setPreviewBuffer(result.audioBuffer);
        resetPlayer();
      }
    } catch (error) {
      if (!isCurrent()) return;
      const message = (error as Error).message || 'Mastering failed.';
      setRenderState({ status: 'error', progress: 0, message, error: message });
      setMasteredBuffer(null);
      masteredFeaturesRef.current = undefined;
      if (latest.current.previewMode === 'mastered') {
        returnToOriginal();
        resetPlayer();
      }
    }
  }, [engineRef, latest, resetPlayer, returnToOriginal]);

  const changeSettings = useCallback((next: MasteringSettings) => {
    const previous = latest.current.settings;
    setSettings(next);
    if (isOnlyLevelMatchChange(previous, next)) return;

    invalidateMaster();
    if (!engineRef.current?.originalAudioBuffer) return;
    setRenderState({ status: 'idle', progress: 0, message: 'Master settings changed. Render master to use them.' });
    if (latest.current.previewMode === 'mastered') returnToOriginal();
    resetPlayer();
  }, [engineRef, invalidateMaster, latest, resetPlayer, returnToOriginal]);

  const changePreviewMode = useCallback((mode: MasteringPreviewMode) => {
    const current = latest.current;
    if (mode === 'mastered' && !current.masteredBuffer) return;
    if (mode === current.previewMode) return;
    setPreviewMode(mode);
    setAudioFeatures(mode === 'mastered' ? masteredFeaturesRef.current : originalFeaturesRef.current);
    engineRef.current?.setPreviewBuffer(mode === 'mastered' ? current.masteredBuffer : null);
    engineRef.current?.setPreviewGainDb(previewMatchGainDb(current.settings, current.analysis, mode));
  }, [engineRef, latest]);

  /** The audio an export should use: the rendered master if there is one, otherwise the original. */
  const getExportAudio = useCallback((): ExportAudio | null => {
    const original = engineRef.current?.originalAudioBuffer;
    if (!original) return null;
    const { masteredBuffer: master, renderState: state } = latest.current;
    if (master && state.status === 'ready') return { buffer: master, mode: 'mastered', features: masteredFeaturesRef.current };
    return { buffer: original, mode: 'original', features: originalFeaturesRef.current };
  }, [engineRef, latest]);

  return {
    settings,
    renderState,
    analysis,
    masteredBuffer,
    previewMode,
    audioFeatures,
    /** Features of the original audio, regardless of which version is audible (used by Auto Direct). */
    originalFeaturesRef,
    canExportMasteredWav: !!masteredBuffer && renderState.status === 'ready',
    analyzeLoaded,
    reportLoadFailure,
    render,
    changeSettings,
    changePreviewMode,
    getExportAudio,
  };
}
