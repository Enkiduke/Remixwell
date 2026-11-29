import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, Tooltip } from '@fluentui/react-components';
import { Add24Regular, Dismiss16Regular, FolderSearch20Regular, MusicNote224Filled, Search20Regular } from '@fluentui/react-icons';
import { EFFECTS, EFFECT_CATEGORIES } from '../effects/registry';
import { relinkAsset } from '../project/file';
import { ACCEPT, importFiles } from '../project/media';
import { desktop } from '../platform/desktop';
import { selectSelectedClip, useEditor } from '../project/store';
import { formatTime } from '../project/timeline';
import { DND, TRANSITIONS } from '../project/transitions';
import { DEFAULT_TRANSITION_DURATION, type MediaAsset, type TransitionType } from '../project/types';
import { effectThumbnails } from '../render/thumbnails';
import { toast } from './toast';
import { TransitionArt } from './TransitionArt';
import { ExportPanel } from './ExportPanel';
import { LyricsPanel } from './LyricsPanel';
import { AudioPanel } from './AudioPanel';

const TITLES = { media: 'Your media', effects: 'Effects', transitions: 'Transitions', text: 'Lyrics', audio: 'Audio', export: 'Export' };

export function SidePanel() {
  const panel = useEditor((s) => s.panel);
  const setPanelOpen = useEditor((s) => s.setPanelOpen);
  return (
    <aside className="panel">
      <div className="panel-head">
        {TITLES[panel]}
        <Tooltip content="Close panel" relationship="label">
          <Button size="small" appearance="subtle" icon={<Dismiss16Regular />} onClick={() => setPanelOpen(false)} />
        </Tooltip>
      </div>
      <div className="panel-body">
        {panel === 'media' && <MediaPanel />}
        {panel === 'effects' && <EffectsPanel />}
        {panel === 'transitions' && <TransitionsPanel />}
        {panel === 'text' && <LyricsPanel />}
        {panel === 'audio' && <AudioPanel />}
        {panel === 'export' && <ExportPanel />}
      </div>
    </aside>
  );
}

/** Imports files and reports anything that failed. */
export async function importAndAdd(files: File[], addToTimeline = false) {
  const { assets, errors } = await importFiles(files);
  const editor = useEditor.getState();
  if (assets.length) editor.addAssets(assets);
  for (const error of errors) toast(error);
  if (addToTimeline) for (const asset of assets) useEditor.getState().addToTimeline(asset.id);
  return assets;
}

function MediaPanel() {
  const assets = useEditor((s) => s.project.assets);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  return (
    <>
      <Button appearance="primary" icon={<Add24Regular />} style={{ width: '100%' }} onClick={() => input.current?.click()}>
        Import media
      </Button>
      <input
        ref={input} type="file" multiple accept={ACCEPT} hidden
        onChange={(e) => { void importAndAdd(Array.from(e.target.files ?? [])); e.target.value = ''; }}
      />
      <div
        className={`dropzone${over ? ' over' : ''}`}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void importAndAdd(Array.from(e.dataTransfer.files)); }}
      >
        Drop photos, videos or a song here
      </div>
      {assets.length === 0 ? (
        <p className="hint">Import a still image, one or more video clips, and your song. Then drag them onto the timeline, or hover and click +.</p>
      ) : (
        <>
          <div className="section-title">{assets.length} item{assets.length === 1 ? '' : 's'}</div>
          <MissingNote />
          <div className="media-grid">{assets.map((asset) => <MediaItem key={asset.id} asset={asset} />)}</div>
        </>
      )}
    </>
  );
}

/** Picks the moved file for a missing asset; other missing files in that folder are relinked with it. */
export async function locateAsset(asset: MediaAsset) {
  if (!desktop) return;
  const path = await desktop.locateFile({ name: asset.name, kind: asset.kind, lastPath: asset.path });
  if (!path) return;
  try {
    const names = await relinkAsset(asset.id, path);
    const still = useEditor.getState().project.assets.filter((a) => a.missing).length;
    toast(`Relinked ${names.length === 1 ? names[0] : `${names.length} files`}${still ? `. ${still} still missing.` : '. Nothing is missing now.'}`);
  } catch (error) {
    toast((error as Error).message);
  }
}

function MissingNote() {
  const missing = useEditor((s) => s.project.assets.filter((a) => a.missing).length);
  if (!missing) return null;
  return (
    <p className="hint" style={{ color: 'var(--danger)' }}>
      {missing} file{missing === 1 ? ' is' : 's are'} missing (moved or renamed).
      {desktop ? ' Click Locate… on one; others in the same folder are found with it.' : ' Locate them in the desktop app.'}
    </p>
  );
}

function MediaItem({ asset }: { asset: MediaAsset }) {
  const addToTimeline = useEditor((s) => s.addToTimeline);
  const isSong = useEditor((s) => s.project.audio?.assetId === asset.id);
  return (
    <div
      className="media-item" draggable title={asset.name}
      onDragStart={(e) => { e.dataTransfer.setData(DND.asset, asset.id); e.dataTransfer.effectAllowed = 'copy'; }}
      onDoubleClick={() => addToTimeline(asset.id)}
    >
      <div className={`media-thumb${asset.kind === 'audio' ? ' audio' : ''}`}>
        {asset.kind === 'audio' ? <MusicNote224Filled fontSize={32} /> : <img src={asset.thumbnail} alt="" draggable={false} />}
        {asset.kind !== 'image' && <span className="badge">{formatTime(asset.duration)}</span>}
        {asset.missing && <span className="badge" style={{ left: 'auto', right: 4, top: 4, bottom: 'auto', background: 'var(--danger)' }}>Missing</span>}
        {asset.missing && desktop && (
          <button className="locate" title={`Find ${asset.name} on this PC`} onClick={() => void locateAsset(asset)}>
            <FolderSearch20Regular fontSize={16} /> Locate…
          </button>
        )}
        {isSong && <span className="badge" style={{ left: 'auto', right: 4, background: 'var(--accent)' }}>On timeline</span>}
        <button className="add" title="Add to timeline" onClick={() => addToTimeline(asset.id)}><Add24Regular fontSize={16} /></button>
      </div>
      <div className="media-name">{asset.name}</div>
    </div>
  );
}

/** Effect previews render on the selected clip's picture when there is one, otherwise on a sample scene. */
function usePreviewSource() {
  const clip = useEditor(selectSelectedClip);
  const asset = useEditor((s) => (clip ? s.project.assets.find((a) => a.id === clip.assetId) : undefined));
  const [source, setSource] = useState<{ key: string; image: HTMLImageElement | null }>({ key: 'sample', image: null });
  useEffect(() => {
    const url = asset ? (asset.kind === 'image' ? asset.url : asset.thumbnail) : undefined;
    if (!asset || !url) { setSource({ key: 'sample', image: null }); return; }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => setSource({ key: asset.id, image: img });
    img.src = url;
  }, [asset]);
  return source;
}

function EffectsPanel() {
  const clip = useEditor(selectSelectedClip);
  const hasClips = useEditor((s) => s.project.clips.length > 0);
  const addEffect = useEditor((s) => s.addEffect);
  const [query, setQuery] = useState('');
  const [thumbs, setThumbs] = useState<Map<string, string>>(new Map());
  const source = usePreviewSource();

  useEffect(() => {
    let live = true;
    void effectThumbnails(source.key, source.image, (map) => { if (live) setThumbs(map); });
    return () => { live = false; };
  }, [source]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return EFFECT_CATEGORIES.map((category) => ({
      category,
      effects: EFFECTS.filter((e) => e.category === category && (!q || e.label.toLowerCase().includes(q) || e.description.toLowerCase().includes(q))),
    })).filter((g) => g.effects.length > 0);
  }, [query]);

  return (
    <>
      <Input className="search" contentBefore={<Search20Regular />} placeholder="Search effects" value={query} onChange={(_, d) => setQuery(d.value)} />
      <p className="hint">
        {clip ? 'Click an effect to add it to the selected clip, or drag it onto any clip.' : hasClips ? 'Select a clip on the timeline, then click an effect, or drag it onto a clip.' : 'Add media to the timeline first.'}
      </p>
      {groups.map((group) => (
        <div key={group.category}>
          <div className="section-title">{group.category}</div>
          <div className="tile-grid">
            {group.effects.map((effect) => (
              <Tooltip key={effect.id} content={effect.description} relationship="description" positioning="after">
                <button
                  className="tile" draggable
                  onDragStart={(e) => { e.dataTransfer.setData(DND.effect, effect.id); e.dataTransfer.effectAllowed = 'copy'; }}
                  onClick={() => (clip ? addEffect(clip.id, effect.id) : toast(hasClips ? 'Select a clip first' : 'Add media to the timeline first'))}
                >
                  <div className="tile-art" style={{ background: '#111' }}>
                    {thumbs.get(effect.id) && <img src={thumbs.get(effect.id)} alt="" draggable={false} />}
                  </div>
                  <div className="tile-label">{effect.label}</div>
                </button>
              </Tooltip>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

function TransitionsPanel() {
  const clips = useEditor((s) => s.project.clips);
  const selected = useEditor((s) => s.selectedClipId);
  const { setTransition, setTransitionAll, setEdgeTransition, setTransitionEdge } = useEditor.getState();
  const edge = useEditor((s) => s.transitionEdge);
  const intro = useEditor((s) => s.project.intro);
  const outro = useEditor((s) => s.project.outro);
  const [duration, setDuration] = useState(DEFAULT_TRANSITION_DURATION);
  const selectedIndex = clips.findIndex((c) => c.id === selected);
  // Clicking applies to the cut before the selected clip (or after it, when the first clip is selected).
  const targetIndex = selectedIndex > 0 ? selectedIndex : selectedIndex === 0 && clips.length > 1 ? 1 : -1;

  const apply = (type: TransitionType) => {
    if (edge) { setEdgeTransition(edge, { type, duration }); return; }
    if (clips.length < 2) { toast('Add at least two clips to use transitions'); return; }
    if (targetIndex < 0) { toast('Select a clip, or drag the transition onto a cut between clips'); return; }
    setTransition(clips[targetIndex].id, { type, duration });
  };

  return (
    <>
      <p className="hint">Drag a transition onto the join between two clips, or onto the start or end of the video. Or select a clip and click one.</p>
      {edge && (
        <div className="edge-target">
          Applies to the <b>{edge === 'intro' ? 'start of the video (from black)' : 'end of the video (to black)'}</b>
          {(edge === 'intro' ? intro : outro) && <Button size="small" appearance="subtle" onClick={() => setEdgeTransition(edge, undefined)}>Remove</Button>}
          <Button size="small" appearance="subtle" onClick={() => setTransitionEdge(null)}>Done</Button>
        </div>
      )}
      <div className="field">
        <span className="label">Duration: {duration.toFixed(1)}s</span>
        <input type="range" min={0.2} max={3} step={0.1} value={duration} onChange={(e) => setDuration(Number(e.target.value))} style={{ width: '100%', accentColor: 'var(--accent)' }} />
      </div>
      <div className="row" style={{ marginBottom: 6 }}>
        <Button size="small" disabled={clips.length < 2} onClick={() => setTransitionAll({ type: 'crossfade', duration })}>Cross fade all cuts</Button>
        <Button size="small" appearance="subtle" disabled={clips.length < 2} onClick={() => setTransitionAll(undefined)}>Remove all</Button>
      </div>
      <div className="row" style={{ marginBottom: 6 }}>
        <Button size="small" disabled={!clips.length} onClick={() => { setEdgeTransition('intro', { type: 'crossfade', duration }); setEdgeTransition('outro', { type: 'crossfade', duration }); }}>Fade in at start and out at end</Button>
      </div>
      {(['Fades', 'Wipes & slides', 'Stylish'] as const).map((group) => (
        <div key={group}>
          <div className="section-title">{group}</div>
          <div className="tile-grid">
            {TRANSITIONS.filter((t) => t.group === group).map((t) => (
              <button
                key={t.type} className="tile" draggable
                onDragStart={(e) => { e.dataTransfer.setData(DND.transition, JSON.stringify({ type: t.type, duration })); e.dataTransfer.effectAllowed = 'copy'; }}
                onClick={() => apply(t.type)}
              >
                <div className="tile-art"><TransitionArt type={t.type} /></div>
                <div className="tile-label">{t.label}</div>
              </button>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
