import React, { useState } from 'react';
import type {
  MasteringAnalysis,
  MasteringEqPreset,
  MasteringPreset,
  MasteringPreviewMode,
  MasteringRenderState,
  MasteringSettings,
  MasteringTarget,
} from '../types';
import {
  applyMasteringEqPreset,
  applyMasteringTarget,
  buildMasteringPreset,
  MASTERING_EQ_PRESET_LABELS,
  MASTERING_PRESET_LABELS,
  MASTERING_TARGET_LABELS,
} from '../mastering/presets';

interface Props {
  settings: MasteringSettings;
  renderState: MasteringRenderState;
  analysis: MasteringAnalysis;
  previewMode: MasteringPreviewMode;
  hasAudio: boolean;
  hasMasteredAudio: boolean;
  duration: number;
  onSettingsChange: (settings: MasteringSettings) => void;
  onRender: () => void;
  onPreviewModeChange: (mode: MasteringPreviewMode) => void;
}

const PRESETS = Object.keys(MASTERING_PRESET_LABELS) as MasteringPreset[];
const TARGETS = Object.keys(MASTERING_TARGET_LABELS) as MasteringTarget[];
const EQ_PRESETS = Object.entries(MASTERING_EQ_PRESET_LABELS) as Array<[MasteringEqPreset, string]>;

function formatDb(value: number | null) {
  return value === null ? '--' : `${value.toFixed(1)} dB`;
}

function formatLufs(value: number | null) {
  return value === null ? '--' : `${value.toFixed(1)} LUFS`;
}

function renderChain(settings: MasteringSettings): string[] {
  const chain = [
    settings.normalizeLoudness && `Normalize to ${settings.targetLufs} LUFS`,
    settings.truePeakLimit && `Limit peaks at ${settings.truePeakCeiling.toFixed(1)} dB`,
    settings.deharsh && 'De-harsh',
    settings.cleanLowEnd && 'Clean lows',
    settings.centerBass && 'Mono bass',
    settings.cutMud && 'Cut mud',
    settings.addAir && 'Add air',
    settings.tapeWarmth && 'Tape warmth',
    settings.addPunch && 'Add punch',
    settings.glueCompression && 'Glue',
    settings.eqPreset !== 'flat' && `${MASTERING_EQ_PRESET_LABELS[settings.eqPreset]} EQ`,
    settings.stereoWidth !== 100 && `${settings.stereoWidth}% width`,
    settings.inputGain !== 0 && `${settings.inputGain.toFixed(1)} dB input`,
  ].filter(Boolean) as string[];

  return chain.length > 0 ? chain : ['Natural pass-through'];
}

function finalAudioStatus(
  renderState: MasteringRenderState,
  hasMasteredAudio: boolean
): { label: string; detail: string } {
  if (renderState.status === 'rendering') {
    return {
      label: 'Rendering Master',
      detail: 'The mastered audio is being prepared now.',
    };
  }

  if (hasMasteredAudio && renderState.status === 'ready') {
    return {
      label: 'Mastered Audio Ready',
      detail: 'Exports will use this mastered audio.',
    };
  }

  return {
    label: 'Original Audio',
    detail: 'Render a master to use mastered audio in exports.',
  };
}

const MasteringPanelView: React.FC<Props> = ({
  settings,
  renderState,
  analysis,
  previewMode,
  hasAudio,
  hasMasteredAudio,
  duration,
  onSettingsChange,
  onRender,
  onPreviewModeChange,
}) => {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const isBusy = renderState.status === 'rendering' || renderState.status === 'analyzing';
  const isLongAudio = duration > 8 * 60;
  const update = (patch: Partial<MasteringSettings>) => onSettingsChange({ ...settings, ...patch });
  const chain = renderChain(settings);
  const finalAudio = finalAudioStatus(renderState, hasMasteredAudio);
  const canRenderMaster = hasAudio && !isBusy;

  return (
    <div className="mastering-panel">
      <div className="editor-header">
        <h3>🎚️ Audio Mastering</h3>
        <button
          className="collapse-toggle"
          onClick={() => setCollapsed(!collapsed)}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand Audio Mastering' : 'Collapse Audio Mastering'}
        >
          {collapsed ? '▸' : '▾'}
        </button>
      </div>

      {!collapsed && (
        <>
      <div className={`applied-master-card ${hasMasteredAudio && renderState.status === 'ready' ? 'enabled' : ''}`}>
        <div className="mastering-flow-header">
          <span>Final video audio</span>
          <strong>{finalAudio.label}</strong>
        </div>
        <div className="applied-master-grid">
          <div>
            <span>Selected recipe</span>
            <strong>{MASTERING_PRESET_LABELS[settings.preset].label}</strong>
          </div>
          <div>
            <span>Loudness target</span>
            <strong>{MASTERING_TARGET_LABELS[settings.target].label}</strong>
          </div>
          <div>
            <span>Strength</span>
            <strong>{Math.round(settings.strength * 100)}%</strong>
          </div>
        </div>
        <div className={`applied-chain ${hasMasteredAudio && renderState.status === 'ready' ? '' : 'inactive'}`}>
          {chain.map((item) => <span key={item}>{item}</span>)}
        </div>
        <small>{finalAudio.detail}</small>
        {hasMasteredAudio && settings.levelMatchEnabled && (
          <small>Level Match is preview-only and will not change exports.</small>
        )}
      </div>

      <div className="style-section">
        <label>Master recipe</label>
        <select
          value={settings.preset}
          disabled={!hasAudio || isBusy}
          onChange={(event) => onSettingsChange({
            ...buildMasteringPreset(event.target.value as MasteringPreset, {
              levelMatchEnabled: settings.levelMatchEnabled,
            }),
          })}
        >
          {PRESETS.map((preset) => (
            <option key={preset} value={preset}>{MASTERING_PRESET_LABELS[preset].label}</option>
          ))}
        </select>
        <div className="style-hint">{MASTERING_PRESET_LABELS[settings.preset].description}</div>
      </div>

      <div className="style-section">
        <label>Loudness target</label>
        <select
          value={settings.target}
          disabled={!hasAudio || isBusy}
          onChange={(event) => onSettingsChange(applyMasteringTarget(settings, event.target.value as MasteringTarget))}
        >
          {TARGETS.map((target) => (
            <option key={target} value={target}>{MASTERING_TARGET_LABELS[target].label}</option>
          ))}
        </select>
        <div className="style-hint">{MASTERING_TARGET_LABELS[settings.target].description}</div>
      </div>

      <div className="control-grid">
        <label>Strength: {Math.round(settings.strength * 100)}%
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={settings.strength}
            disabled={!hasAudio || isBusy}
            onChange={(event) => update({ strength: +event.target.value })}
          />
        </label>
      </div>

      <div className="segmented-row">
        <button className={previewMode === 'original' ? 'active' : ''} onClick={() => onPreviewModeChange('original')}>
          Original
        </button>
        <button
          className={previewMode === 'mastered' ? 'active' : ''}
          disabled={!hasMasteredAudio}
          title={hasMasteredAudio ? 'Preview mastered audio' : 'Render mastering first'}
          onClick={() => onPreviewModeChange('mastered')}
        >
          Mastered
        </button>
      </div>

      <label className="switch-row level-match-row">
        <input
          type="checkbox"
          checked={settings.levelMatchEnabled}
          onChange={(event) => update({ levelMatchEnabled: event.target.checked })}
        />
        <span>Level Match A/B</span>
      </label>

      <div className={`mastering-status ${renderState.status}`}>
        <span>{renderState.message}</span>
        {(isBusy || renderState.status === 'stale') && (
          <div className="progress-bar">
            <div className="progress-fill" style={{ width: `${Math.max(0.05, renderState.progress) * 100}%` }} />
          </div>
        )}
      </div>

      {isLongAudio && (
        <div className="style-hint">Long songs can take a bit to master in the browser.</div>
      )}

      <div className="mastering-meter-grid">
        <div><span>Input</span><strong>{formatLufs(analysis.inputLufs)}</strong></div>
        <div><span>Peak</span><strong>{formatDb(analysis.inputTruePeak)}</strong></div>
        <div><span>Output</span><strong>{formatLufs(analysis.outputLufs)}</strong></div>
      </div>

      <button className="btn btn-primary btn-block" disabled={!canRenderMaster} onClick={onRender}>
        Render Master
      </button>

      <button className="btn btn-secondary btn-block" onClick={() => setAdvancedOpen(!advancedOpen)}>
        {advancedOpen ? 'Hide Advanced' : 'Show Advanced'}
      </button>

      {advancedOpen && (
        <div className="mastering-advanced">
          <div className="control-grid two">
            <label>Target: {settings.targetLufs} LUFS
              <input type="range" min={-18} max={-8} step={1} value={settings.targetLufs}
                onChange={(event) => update({ targetLufs: +event.target.value })} />
            </label>
            <label>Ceiling: {settings.truePeakCeiling.toFixed(1)} dB
              <input type="range" min={-3} max={-0.1} step={0.1} value={settings.truePeakCeiling}
                onChange={(event) => update({ truePeakCeiling: +event.target.value })} />
            </label>
            <label>Input gain: {settings.inputGain.toFixed(1)} dB
              <input type="range" min={-12} max={12} step={0.1} value={settings.inputGain}
                onChange={(event) => update({ inputGain: +event.target.value })} />
            </label>
            <label>Width: {settings.stereoWidth}%
              <input type="range" min={60} max={160} step={1} value={settings.stereoWidth}
                onChange={(event) => update({ stereoWidth: +event.target.value })} />
            </label>
          </div>

          <div className="style-section">
            <label>EQ shape</label>
            <select value={settings.eqPreset} onChange={(event) => onSettingsChange(applyMasteringEqPreset(settings, event.target.value as MasteringEqPreset))}>
              {EQ_PRESETS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>

          <div className="control-grid two">
            <label>80Hz: {settings.eqLow.toFixed(1)} dB<input type="range" min={-6} max={6} step={0.5} value={settings.eqLow} onChange={(event) => update({ eqLow: +event.target.value, eqPreset: 'flat' })} /></label>
            <label>250Hz: {settings.eqLowMid.toFixed(1)} dB<input type="range" min={-6} max={6} step={0.5} value={settings.eqLowMid} onChange={(event) => update({ eqLowMid: +event.target.value, eqPreset: 'flat' })} /></label>
            <label>1kHz: {settings.eqMid.toFixed(1)} dB<input type="range" min={-6} max={6} step={0.5} value={settings.eqMid} onChange={(event) => update({ eqMid: +event.target.value, eqPreset: 'flat' })} /></label>
            <label>4kHz: {settings.eqHighMid.toFixed(1)} dB<input type="range" min={-6} max={6} step={0.5} value={settings.eqHighMid} onChange={(event) => update({ eqHighMid: +event.target.value, eqPreset: 'flat' })} /></label>
            <label>12kHz: {settings.eqHigh.toFixed(1)} dB<input type="range" min={-6} max={6} step={0.5} value={settings.eqHigh} onChange={(event) => update({ eqHigh: +event.target.value, eqPreset: 'flat' })} /></label>
          </div>

          <div className="effect-toggle-grid">
            {([
              ['normalizeLoudness', 'Normalize'],
              ['truePeakLimit', 'True peak'],
              ['cleanLowEnd', 'Clean lows'],
              ['centerBass', 'Mono bass'],
              ['deharsh', 'De-harsh'],
              ['addAir', 'Add air'],
              ['tapeWarmth', 'Tape warmth'],
              ['addPunch', 'Add punch'],
              ['glueCompression', 'Glue'],
              ['cutMud', 'Cut mud'],
            ] as Array<[keyof MasteringSettings, string]>).map(([key, label]) => (
              <label className="effect-toggle" key={String(key)}>
                <input type="checkbox" checked={Boolean(settings[key])} onChange={(event) => update({ [key]: event.target.checked } as Partial<MasteringSettings>)} />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
};

/** Memoized so unrelated app state (playback, export progress) doesn't re-render this panel. */
export const MasteringPanel = React.memo(MasteringPanelView);
