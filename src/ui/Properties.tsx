import { useState } from 'react';
import { Button, Menu, MenuItem, MenuList, MenuPopover, MenuTrigger, Tab, TabList, Tooltip } from '@fluentui/react-components';
import { Add24Regular, ArrowDown16Regular, ArrowReset24Regular, ArrowUp16Regular, CopyArrowRight24Regular, Delete24Regular, Dismiss16Regular, Eye24Regular, EyeOff24Regular, Wand24Regular } from '@fluentui/react-icons';
import { EFFECTS, EFFECT_CATEGORIES, getEffect } from '../effects/registry';
import type { EffectInstance, ParamDef, ParamValue } from '../effects/types';
import { selectSelectedClip, useEditor } from '../project/store';
import { formatTime } from '../project/timeline';
import { TRANSITIONS } from '../project/transitions';
import type { ClipTransform, MotionPreset, Transition, VideoClip } from '../project/types';
import { DEFAULT_CLIP_VOLUME, MAX_CLIP_VOLUME } from '../audio/clipAudio';
import { BalanceSlider } from './AudioPanel';
import { Slider, Toggle } from './controls';

type TabId = 'effects' | 'adjust' | 'clip';

export function Properties() {
  const clip = useEditor(selectSelectedClip);
  const [tab, setTab] = useState<TabId>('effects');
  if (!clip) {
    return (
      <aside className="props">
        <div className="props-empty">
          <Wand24Regular fontSize={36} />
          <div>Select a clip on the timeline to add effects, adjust framing and motion, or change its length.</div>
        </div>
      </aside>
    );
  }
  return (
    <aside className="props">
      <TabList selectedValue={tab} onTabSelect={(_, d) => setTab(d.value as TabId)} size="small" style={{ padding: '8px 8px 0' }}>
        <Tab value="effects">Effects{clip.effects.length ? ` (${clip.effects.length})` : ''}</Tab>
        <Tab value="adjust">Framing & motion</Tab>
        <Tab value="clip">Clip</Tab>
      </TabList>
      <div className="panel-body" style={{ paddingTop: 10 }}>
        {tab === 'effects' && <EffectStack clip={clip} />}
        {tab === 'adjust' && <Framing clip={clip} />}
        {tab === 'clip' && <ClipSettings clip={clip} />}
      </div>
    </aside>
  );
}

// ------------------------------------------------------------------------------------------------ effects

function EffectStack({ clip }: { clip: VideoClip }) {
  const { addEffect, applyEffectsToAll } = useEditor.getState();
  const clipCount = useEditor((s) => s.project.clips.length);
  return (
    <>
      <div className="row" style={{ marginBottom: 10 }}>
        <Menu>
          <MenuTrigger disableButtonEnhancement><Button appearance="primary" icon={<Add24Regular />}>Add effect</Button></MenuTrigger>
          <MenuPopover style={{ maxHeight: 420, overflow: 'auto' }}>
            <MenuList>
              {EFFECT_CATEGORIES.flatMap((category) => {
                const list = EFFECTS.filter((e) => e.category === category);
                if (!list.length) return [];
                return [
                  <div key={`h-${category}`} style={{ padding: '6px 10px 2px', fontSize: 11, color: 'var(--text-3)', fontWeight: 600 }}>{category}</div>,
                  ...list.map((e) => <MenuItem key={e.id} onClick={() => addEffect(clip.id, e.id)}>{e.label}</MenuItem>),
                ];
              })}
            </MenuList>
          </MenuPopover>
        </Menu>
        {clipCount > 1 && clip.effects.length > 0 && (
          <Tooltip content="Copy this clip's effects to every clip" relationship="label">
            <Button appearance="subtle" icon={<CopyArrowRight24Regular />} onClick={() => applyEffectsToAll(clip.id)}>Apply to all</Button>
          </Tooltip>
        )}
      </div>
      {clip.effects.length === 0 && <p className="hint">No effects yet. Browse the Effects library on the left to see previews, or use Add effect. Effects stack top to bottom.</p>}
      {clip.effects.map((effect, index) => (
        <EffectCard key={effect.id} clipId={clip.id} effect={effect} index={index} count={clip.effects.length} />
      ))}
    </>
  );
}

function EffectCard({ clipId, effect, index, count }: { clipId: string; effect: EffectInstance; index: number; count: number }) {
  const def = getEffect(effect.type);
  const [open, setOpen] = useState(true);
  const { setEffectParam, toggleEffect, removeEffect, moveEffect, resetEffect } = useEditor.getState();
  if (!def) return null;
  return (
    <div className="effect-card">
      <div className="effect-card-head">
        <span className={`name${effect.enabled ? '' : ' off'}`} onClick={() => setOpen(!open)} title={def.description}>{def.label}</span>
        <Tooltip content={effect.enabled ? 'Hide' : 'Show'} relationship="label">
          <Button size="small" appearance="subtle" icon={effect.enabled ? <Eye24Regular fontSize={16} /> : <EyeOff24Regular fontSize={16} />} onClick={() => toggleEffect(clipId, effect.id)} />
        </Tooltip>
        <Button size="small" appearance="subtle" icon={<ArrowUp16Regular />} disabled={index === 0} onClick={() => moveEffect(clipId, effect.id, index - 1)} aria-label="Move up" />
        <Button size="small" appearance="subtle" icon={<ArrowDown16Regular />} disabled={index === count - 1} onClick={() => moveEffect(clipId, effect.id, index + 1)} aria-label="Move down" />
        <Tooltip content="Reset" relationship="label"><Button size="small" appearance="subtle" icon={<ArrowReset24Regular fontSize={16} />} onClick={() => resetEffect(clipId, effect.id)} /></Tooltip>
        <Tooltip content="Remove" relationship="label"><Button size="small" appearance="subtle" icon={<Dismiss16Regular />} onClick={() => removeEffect(clipId, effect.id)} /></Tooltip>
      </div>
      {open && (
        <div className="effect-card-body">
          {def.params.map((param) => (
            <ParamControl key={param.key} param={param} value={effect.params[param.key] ?? param.default} onChange={(v) => setEffectParam(clipId, effect.id, param.key, v)} />
          ))}
        </div>
      )}
    </div>
  );
}

export function ParamControl({ param, value, onChange }: { param: ParamDef; value: ParamValue; onChange: (value: ParamValue) => void }) {
  if (param.type === 'number') {
    const n = Number(value);
    const digits = (param.step ?? 0.01) >= 1 ? 0 : (param.step ?? 0.01) >= 0.1 ? 1 : 2;
    return (
      <div className="param" title={param.help}>
        <label>{param.label}<span className="value">{n.toFixed(digits)}{param.unit ?? ''}</span></label>
        <input type="range" min={param.min} max={param.max} step={param.step ?? 0.01} value={n} onChange={(e) => onChange(Number(e.target.value))} onDoubleClick={() => onChange(param.default)} />
      </div>
    );
  }
  if (param.type === 'color') {
    return (
      <div className="param inline" title={param.help}>
        <label>{param.label}</label>
        <input className="swatch" type="color" value={String(value)} onChange={(e) => onChange(e.target.value)} />
      </div>
    );
  }
  if (param.type === 'bool') {
    return (
      <div className="param inline" title={param.help}>
        <label>{param.label}</label>
        <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} style={{ accentColor: 'var(--accent)' }} />
      </div>
    );
  }
  return (
    <div className="field" title={param.help}>
      <span className="label">{param.label}</span>
      <div className="chip-grid">
        {param.options.map((o) => <button key={o.value} className={`chip${o.value === value ? ' on' : ''}`} onClick={() => onChange(o.value)}>{o.label}</button>)}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ framing

const MOTIONS: Array<{ id: MotionPreset; label: string }> = [
  { id: 'none', label: 'None' }, { id: 'zoomIn', label: 'Zoom in' }, { id: 'zoomOut', label: 'Zoom out' },
  { id: 'panLeft', label: 'Pan left' }, { id: 'panRight', label: 'Pan right' }, { id: 'panUp', label: 'Pan up' }, { id: 'panDown', label: 'Pan down' },
];


function Framing({ clip }: { clip: VideoClip }) {
  const updateClip = useEditor((s) => s.updateClip);
  const t = clip.transform;
  const set = (patch: Partial<ClipTransform>) => updateClip(clip.id, { transform: { ...t, ...patch } });
  return (
    <>
      <div className="field">
        <span className="label">Fit</span>
        <div className="chip-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <button className={`chip${t.fit === 'cover' ? ' on' : ''}`} onClick={() => set({ fit: 'cover' })}>Fill frame</button>
          <button className={`chip${t.fit === 'contain' ? ' on' : ''}`} onClick={() => set({ fit: 'contain' })}>Fit (blurred bars)</button>
        </div>
      </div>
      <Slider label="Zoom" value={t.scale} min={0.5} max={3} step={0.01} onChange={(v) => set({ scale: v })} format={(v) => `${Math.round(v * 100)}%`} reset={1} />
      <Slider label="Horizontal position" value={t.offsetX} min={0} max={1} step={0.01} onChange={(v) => set({ offsetX: v })} format={(v) => `${Math.round(v * 100)}%`} reset={0.5} />
      <Slider label="Vertical position" value={t.offsetY} min={0} max={1} step={0.01} onChange={(v) => set({ offsetY: v })} format={(v) => `${Math.round(v * 100)}%`} reset={0.5} />
      <div className="field">
        <span className="label">Motion (Ken Burns)</span>
        <div className="chip-grid">
          {MOTIONS.map((m) => <button key={m.id} className={`chip${t.motion === m.id ? ' on' : ''}`} onClick={() => set({ motion: m.id })}>{m.label}</button>)}
        </div>
      </div>
      {t.motion !== 'none' && <Slider label="Motion strength" value={t.motionAmount} min={0} max={1} step={0.01} onChange={(v) => set({ motionAmount: v })} format={(v) => `${Math.round(v * 100)}%`} reset={0.5} />}
      <Button appearance="subtle" icon={<ArrowReset24Regular />} onClick={() => set({ fit: 'cover', scale: 1, offsetX: 0.5, offsetY: 0.5, motion: 'none', motionAmount: 0.5 })}>Reset framing</Button>
    </>
  );
}

// ------------------------------------------------------------------------------------------------ clip

function ClipAudio({ clip }: { clip: VideoClip }) {
  const { updateClip } = useEditor.getState();
  const volume = clip.volume ?? DEFAULT_CLIP_VOLUME;
  return (
    <>
      <div className="section-title">Clip audio</div>
      <Toggle label="Mute this clip" value={!!clip.muted} onChange={(muted) => updateClip(clip.id, { muted })} />
      {!clip.muted && (
        <Slider label="Volume" value={volume} min={0} max={MAX_CLIP_VOLUME} step={0.01} reset={DEFAULT_CLIP_VOLUME}
          format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => updateClip(clip.id, { volume: v })} />
      )}
      <BalanceSlider />
      <p className="hint">The clip's sound follows its trim and fades across transitions.</p>
    </>
  );
}

function TransitionPicker({ title, value, onChange }: { title: string; value: Transition | undefined; onChange: (t: Transition | undefined) => void }) {
  return (
    <>
      <div className="section-title">{title}</div>
      <div className="chip-grid">
        <button className={`chip${!value ? ' on' : ''}`} onClick={() => onChange(undefined)}>None</button>
        {TRANSITIONS.map((t) => (
          <button key={t.type} className={`chip${value?.type === t.type ? ' on' : ''}`}
            onClick={() => onChange({ type: t.type, duration: value?.duration ?? 1 })}>{t.label}</button>
        ))}
      </div>
      {value && (
        <Slider label="Transition length" value={value.duration} min={0.2} max={3} step={0.1}
          onChange={(v) => onChange({ ...value, duration: v })} format={(v) => `${v.toFixed(1)}s`} />
      )}
    </>
  );
}

function ClipSettings({ clip }: { clip: VideoClip }) {
  const asset = useEditor((s) => s.project.assets.find((a) => a.id === clip.assetId));
  const index = useEditor((s) => s.project.clips.findIndex((c) => c.id === clip.id));
  const count = useEditor((s) => s.project.clips.length);
  const intro = useEditor((s) => s.project.intro);
  const outro = useEditor((s) => s.project.outro);
  const { setClipDuration, setTransition, setEdgeTransition, removeClip } = useEditor.getState();
  const isVideo = asset?.kind === 'video';
  const maxLen = isVideo ? asset!.duration - clip.inPoint : 120;
  return (
    <>
      <div className="field"><span className="label">Source</span>{asset?.name ?? 'Missing media'}{isVideo && <span className="muted"> · {formatTime(asset!.duration, true)}</span>}</div>
      <Slider label="Duration" value={clip.duration} min={0.25} max={Math.max(0.25, maxLen)} step={0.05} onChange={(v) => setClipDuration(clip.id, v)} format={(v) => `${v.toFixed(2)}s`} />
      {isVideo && <p className="hint">Trimmed from {formatTime(clip.inPoint, true)}. Drag the clip's edges on the timeline to trim.</p>}
      {isVideo && <ClipAudio clip={clip} />}
      {index > 0
        ? <TransitionPicker title="Transition in" value={clip.transitionIn} onChange={(t) => setTransition(clip.id, t)} />
        : <TransitionPicker title="Start of the video (from black)" value={intro} onChange={(t) => setEdgeTransition('intro', t)} />}
      {index === count - 1 && <TransitionPicker title="End of the video (to black)" value={outro} onChange={(t) => setEdgeTransition('outro', t)} />}
      <div style={{ marginTop: 16 }}>
        <Button appearance="subtle" icon={<Delete24Regular />} onClick={() => removeClip(clip.id)}>Delete clip</Button>
      </div>
    </>
  );
}
