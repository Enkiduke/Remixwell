import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Button, Dropdown, Option, ProgressBar } from '@fluentui/react-components';
import { ArrowDownload24Regular, MusicNote224Filled, Wand24Regular } from '@fluentui/react-icons';
import { changeSettings, downloadMasteredWav, renderMaster, setPreviewMode, useMastering } from '../mastering/controller';
import {
  applyMasteringEqPreset, applyMasteringTarget, buildMasteringPreset,
  MASTERING_EQ_PRESET_LABELS, MASTERING_PRESET_LABELS, MASTERING_TARGET_LABELS,
} from '../mastering/presets';
import { useEditor } from '../project/store';
import { formatTime } from '../project/timeline';
import type { MasteringEqPreset, MasteringPreset, MasteringSettings, MasteringTarget } from '../types';
import { Chips, Slider, Toggle, pct } from './controls';

const PRESETS = Object.keys(MASTERING_PRESET_LABELS) as MasteringPreset[];
const TARGETS = Object.keys(MASTERING_TARGET_LABELS) as MasteringTarget[];
const EQ_PRESETS = Object.keys(MASTERING_EQ_PRESET_LABELS) as MasteringEqPreset[];
const db = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`;
const lufs = (v: number | null) => (v === null ? '–' : `${v.toFixed(1)}`);

/** Song vs clip audio, shared by the Audio panel and a clip's settings. */
export function BalanceSlider() {
  const balance = useEditor((s) => s.project.audioBalance);
  const setAudioBalance = useEditor((s) => s.setAudioBalance);
  const label = (v: number) => (Math.abs(v) < 0.005 ? 'Both full' : v < 0 ? `Clip audio ${Math.round((1 + v) * 100)}%` : `Song ${Math.round((1 - v) * 100)}%`);
  return (
    <Slider label="Song ◂ balance ▸ clip audio" value={balance} min={-1} max={1} step={0.01} reset={0} format={label}
      help="Left turns clip audio down, right turns the song down. Double-click for both at full level." onChange={setAudioBalance} />
  );
}

export function AudioPanel() {
  const song = useEditor((s) => s.project.assets.find((a) => a.id === s.project.audio?.assetId));
  const songs = useEditor(useShallow((s) => s.project.assets.filter((a) => a.kind === 'audio')));
  const projectName = useEditor((s) => s.project.name);
  const setAudio = useEditor((s) => s.setAudio);
  const { settings, renderState, analysis, masteredBuffer, previewMode } = useMastering();
  const [advanced, setAdvanced] = useState(false);
  const busy = renderState.status === 'rendering' || renderState.status === 'analyzing';
  const update = (patch: Partial<MasteringSettings>) => changeSettings({ ...settings, ...patch });

  if (!song) {
    return (
      <>
        <p className="hint">Add your song to master it. It becomes the soundtrack and drives audio-reactive effects.</p>
        {songs.map((a) => (
          <div key={a.id} className="row between" style={{ margin: '6px 0' }}>
            <span>{a.name}</span><Button size="small" appearance="primary" onClick={() => setAudio(a.id)}>Use</Button>
          </div>
        ))}
        {songs.length === 0 && <Button onClick={() => useEditor.getState().setPanel('media')}>Import a song</Button>}
      </>
    );
  }

  return (
    <>
      <div className="song-card">
        <div className="song-icon"><MusicNote224Filled /></div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="song-name">{song.name}</div>
          <div className="muted">{formatTime(song.duration)}</div>
        </div>
        <Button size="small" appearance="subtle" onClick={() => setAudio(null)}>Remove</Button>
      </div>

      <div className="ab-toggle">
        <button className={previewMode === 'original' ? 'on' : ''} onClick={() => setPreviewMode('original')}>Original</button>
        <button className={previewMode === 'mastered' ? 'on' : ''} disabled={!masteredBuffer} onClick={() => setPreviewMode('mastered')}
          title={masteredBuffer ? 'Hear the mastered version' : 'Master the song first'}>Mastered</button>
      </div>

      <div className="meters">
        <div><span>Input</span><strong>{lufs(analysis.inputLufs)}</strong><em>LUFS</em></div>
        <div><span>Peak</span><strong>{analysis.inputTruePeak === null ? '–' : analysis.inputTruePeak.toFixed(1)}</strong><em>dBTP</em></div>
        <div className={analysis.outputLufs !== null ? 'out' : ''}><span>Mastered</span><strong>{lufs(analysis.outputLufs)}</strong><em>LUFS</em></div>
      </div>

      <div className="field">
        <span className="label">Sound</span>
        <Dropdown value={MASTERING_PRESET_LABELS[settings.preset].label} selectedOptions={[settings.preset]} style={{ width: '100%', minWidth: 0 }} disabled={busy}
          onOptionSelect={(_, d) => d.optionValue && changeSettings(buildMasteringPreset(d.optionValue as MasteringPreset, { levelMatchEnabled: settings.levelMatchEnabled }))}>
          {PRESETS.map((p) => <Option key={p} value={p} text={MASTERING_PRESET_LABELS[p].label}>{MASTERING_PRESET_LABELS[p].label}</Option>)}
        </Dropdown>
        <div className="hint">{MASTERING_PRESET_LABELS[settings.preset].description}</div>
      </div>
      <Chips label="Loudness" value={settings.target} columns={3} onChange={(t) => changeSettings(applyMasteringTarget(settings, t))}
        options={TARGETS.map((t) => ({ value: t, label: MASTERING_TARGET_LABELS[t].label }))} />
      <Slider label="Strength" value={settings.strength} min={0} max={1} step={0.01} format={pct} onChange={(v) => update({ strength: v })} />

      <Button appearance="primary" icon={<Wand24Regular />} style={{ width: '100%', marginTop: 6 }} disabled={busy} onClick={() => void renderMaster()}>
        {masteredBuffer ? 'Master again' : 'Master song'}
      </Button>
      <div className={`master-status ${renderState.status}`}>
        {busy && <ProgressBar value={Math.max(0.03, renderState.progress)} thickness="large" style={{ marginBottom: 6 }} />}
        {renderState.message}
      </div>
      <Toggle label="Match loudness when comparing" value={settings.levelMatchEnabled} onChange={(v) => update({ levelMatchEnabled: v })} />
      {masteredBuffer && (
        <Button appearance="subtle" icon={<ArrowDownload24Regular />} onClick={() => void downloadMasteredWav(song.name.replace(/\.[^.]+$/, '') || projectName)}>
          Save mastered WAV
        </Button>
      )}
      <p className="hint">The video export uses the mastered audio once a master is ready.</p>
      <BalanceSlider />

      <button className={`acc-head${advanced ? ' open' : ''}`} onClick={() => setAdvanced(!advanced)}>Fine tune<span>{advanced ? '−' : '+'}</span></button>
      {advanced && (
        <div className="acc-body">
          <Slider label="Target loudness" value={settings.targetLufs} min={-18} max={-8} step={1} format={(v) => `${v} LUFS`} onChange={(v) => update({ targetLufs: v })} />
          <Slider label="Peak ceiling" value={settings.truePeakCeiling} min={-3} max={-0.1} step={0.1} format={db} onChange={(v) => update({ truePeakCeiling: v })} />
          <Slider label="Input gain" value={settings.inputGain} min={-12} max={12} step={0.1} format={db} reset={0} onChange={(v) => update({ inputGain: v })} />
          <Slider label="Stereo width" value={settings.stereoWidth} min={60} max={160} step={1} format={(v) => `${v}%`} reset={100} onChange={(v) => update({ stereoWidth: v })} />
          <Chips label="EQ shape" value={settings.eqPreset} columns={3} onChange={(p) => changeSettings(applyMasteringEqPreset(settings, p))}
            options={EQ_PRESETS.map((p) => ({ value: p, label: MASTERING_EQ_PRESET_LABELS[p] }))} />
          {([['eqLow', '80 Hz'], ['eqLowMid', '250 Hz'], ['eqMid', '1 kHz'], ['eqHighMid', '4 kHz'], ['eqHigh', '12 kHz']] as const).map(([key, label]) => (
            <Slider key={key} label={label} value={settings[key]} min={-6} max={6} step={0.5} format={db} reset={0} onChange={(v) => update({ [key]: v, eqPreset: 'flat' })} />
          ))}
          <div className="section-title">Processing</div>
          {([
            ['normalizeLoudness', 'Normalize loudness'], ['truePeakLimit', 'True-peak limiter'], ['cleanLowEnd', 'Clean low end'],
            ['centerBass', 'Mono bass'], ['cutMud', 'Cut mud'], ['deharsh', 'De-harsh'], ['addAir', 'Add air'],
            ['tapeWarmth', 'Tape warmth'], ['addPunch', 'Add punch'], ['glueCompression', 'Glue compression'],
          ] as Array<[keyof MasteringSettings, string]>).map(([key, label]) => (
            <Toggle key={key} label={label} value={Boolean(settings[key])} onChange={(v) => update({ [key]: v } as Partial<MasteringSettings>)} />
          ))}
        </div>
      )}
    </>
  );
}
