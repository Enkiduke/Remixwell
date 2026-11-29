import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Button, Tooltip } from '@fluentui/react-components';
import { ArrowFit24Regular, Cut24Regular, Delete24Regular, ZoomIn24Regular, ZoomOut24Regular, ImageMultiple24Regular, MusicNote224Regular, TextT24Regular, SlideTransition24Regular, Add24Regular } from '@fluentui/react-icons';
import { player, usePlayhead, usePlaying } from '../player/player';
import { waveformPeaks } from '../audio/waveform';
import { setPreviewMode, useMastering } from '../mastering/controller';
import type { LyricLine } from '../types';
import { useEditor } from '../project/store';
import { formatTime, placeClips, projectDuration, effectiveTransitionDuration } from '../project/timeline';
import { DND, transitionLabel } from '../project/transitions';
import type { MediaAsset, PlacedClip, Transition } from '../project/types';
import { splitAtPlayhead } from './commands';
import { importAndAdd } from './SidePanel';
import { TIMELINE_ORIGIN, clientToContentX, scrollToKeep, timeToX as scaleX, xToTime as scaleT } from './timelineScale';

type Drag =
  | { kind: 'move'; clipId: string; startX: number; dx: number; dropIndex: number | null }
  | { kind: 'trim'; clipId: string; edge: 'left' | 'right'; startX: number; dx: number };

export function Timeline() {
  const project = useEditor((s) => s.project);
  const zoom = useEditor((s) => s.zoom);
  const selectedClipId = useEditor((s) => s.selectedClipId);
  const editor = useEditor.getState();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [activeSeam, setActiveSeam] = useState<number | null>(null);

  const placed = useMemo(() => placeClips(project.clips), [project.clips]);
  const duration = projectDuration(project);
  const contentWidth = scaleX(Math.max(duration + 30, 60), zoom);
  const timeToX = (t: number) => scaleX(t, zoom);

  /** Timeline time under a pointer's clientX. */
  const xToTime = (clientX: number) => {
    const el = scrollRef.current!;
    return scaleT(clientToContentX(clientX, el.getBoundingClientRect().left, el.scrollLeft), zoom);
  };

  /** Index at which something dropped at `time` lands on the magnetic track. */
  const insertionIndex = (time: number) => {
    for (const p of placed) if (time < (p.start + p.end) / 2) return p.index;
    return placed.length;
  };

  const fit = () => {
    const width = scrollRef.current?.clientWidth ?? 800;
    zoomAnchor.current = { time: 0, viewportX: TIMELINE_ORIGIN };
    editor.setZoom((width - TIMELINE_ORIGIN - 40) / Math.max(duration, 5));
  };

  // Zooming keeps one time under the same spot: the pointer for Ctrl + wheel, the playhead for the buttons. Applied
  // once the new width has rendered, so the scroll position isn't clamped to the old one.
  const zoomAnchor = useRef<{ time: number; viewportX: number } | null>(null);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const anchor = zoomAnchor.current;
    zoomAnchor.current = null;
    if (el && anchor) el.scrollLeft = scrollToKeep(anchor.time, zoom, anchor.viewportX);
  }, [zoom]);
  const zoomBy = (factor: number) => {
    const el = scrollRef.current!;
    const { zoom: z } = useEditor.getState();
    const t = player.time();
    const x = scaleX(t, z) - el.scrollLeft;
    // The playhead if it's on screen, otherwise the middle of the view.
    zoomAnchor.current = x >= 0 && x <= el.clientWidth
      ? { time: t, viewportX: x }
      : { time: scaleT(el.scrollLeft + el.clientWidth / 2, z), viewportX: el.clientWidth / 2 };
    editor.setZoom(z * factor);
  };

  useEffect(() => {
    const el = scrollRef.current!;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const { zoom: z, setZoom } = useEditor.getState();
      const rect = el.getBoundingClientRect();
      zoomAnchor.current = { time: scaleT(clientToContentX(event.clientX, rect.left, el.scrollLeft), z), viewportX: event.clientX - rect.left };
      setZoom(z * (event.deltaY < 0 ? 1.15 : 1 / 1.15));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // ---- scrubbing
  const startScrub = (event: ReactPointerEvent) => {
    if (event.button !== 0) return;
    player.pause();
    player.seek(xToTime(event.clientX));
    const move = (e: PointerEvent) => player.seek(xToTime(e.clientX));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // ---- clip move / trim (previewed locally, committed once on release)
  const beginClipDrag = (event: ReactPointerEvent, p: PlacedClip, kind: 'move' | 'left' | 'right') => {
    if (event.button !== 0) return;
    event.stopPropagation();
    editor.selectClip(p.clip.id);
    const startX = event.clientX;
    let current: Drag = kind === 'move'
      ? { kind: 'move', clipId: p.clip.id, startX, dx: 0, dropIndex: null }
      : { kind: 'trim', clipId: p.clip.id, edge: kind, startX, dx: 0 };
    let moved = false;
    const move = (e: PointerEvent) => {
      const dx = e.clientX - startX;
      if (!moved && Math.abs(dx) < 4) return;
      moved = true;
      current = current.kind === 'move'
        ? { ...current, dx, dropIndex: insertionIndex(xToTime(e.clientX)) }
        : { ...current, dx };
      setDrag(current);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDrag(null);
      if (!moved) { if (kind === 'move') player.seek(xToTime(startX)); return; }
      const state = useEditor.getState();
      if (current.kind === 'move' && current.dropIndex !== null) state.moveClip(current.clipId, current.dropIndex);
      else if (current.kind === 'trim') {
        const delta = current.dx / zoom;
        if (current.edge === 'right') state.setClipDuration(current.clipId, p.clip.duration + delta);
        else state.trimClipStart(current.clipId, delta);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // Clip geometry including an in-progress trim.
  const geometry = (p: PlacedClip) => {
    let left = timeToX(p.start);
    let width = p.clip.duration * zoom;
    if (drag?.kind === 'trim' && drag.clipId === p.clip.id) {
      if (drag.edge === 'right') width = Math.max(0.25 * zoom, width + drag.dx);
      else { const d = Math.min(drag.dx, width - 0.25 * zoom); left += d; width -= d; }
    }
    return { left, width };
  };

  // ---- drops from the libraries
  const onTrackDragOver = (event: React.DragEvent) => {
    const types = event.dataTransfer.types;
    if (types.includes(DND.asset) || types.includes('Files')) {
      event.preventDefault();
      setDropIndex(insertionIndex(xToTime(event.clientX)));
    } else if (types.includes(DND.effect) || types.includes(DND.transition)) event.preventDefault();
  };
  const onTrackDrop = async (event: React.DragEvent) => {
    event.preventDefault();
    const index = dropIndex ?? placed.length;
    setDropIndex(null);
    const assetId = event.dataTransfer.getData(DND.asset);
    if (assetId) { editor.addToTimeline(assetId, index); return; }
    if (event.dataTransfer.files.length) {
      const assets = await importAndAdd(Array.from(event.dataTransfer.files));
      assets.forEach((asset, i) => useEditor.getState().addToTimeline(asset.id, index + i));
    }
  };

  const assetsById = useMemo(() => new Map(project.assets.map((a) => [a.id, a])), [project.assets]);
  const song = project.audio ? assetsById.get(project.audio.assetId) : undefined;

  return (
    <section className="card timeline">
      <div className="timeline-toolbar">
        <Tooltip content="Split at playhead (S)" relationship="label"><Button appearance="subtle" icon={<Cut24Regular />} disabled={!placed.length} onClick={splitAtPlayhead} /></Tooltip>
        <Tooltip content="Delete selected clip (Del)" relationship="label">
          <Button appearance="subtle" icon={<Delete24Regular />} disabled={!selectedClipId} onClick={() => selectedClipId && editor.removeClip(selectedClipId)} />
        </Tooltip>
        <div className="spacer" />
        <Tooltip content="Zoom out" relationship="label"><Button appearance="subtle" icon={<ZoomOut24Regular />} onClick={() => zoomBy(1 / 1.4)} /></Tooltip>
        <Tooltip content="Zoom in" relationship="label"><Button appearance="subtle" icon={<ZoomIn24Regular />} onClick={() => zoomBy(1.4)} /></Tooltip>
        <Tooltip content="Zoom to fit" relationship="label"><Button appearance="subtle" icon={<ArrowFit24Regular />} onClick={fit} /></Tooltip>
      </div>
      <div className="timeline-scroll" ref={scrollRef} onPointerDown={(e) => { if (e.target === e.currentTarget) editor.selectClip(null); }}>
        <div className="timeline-content" style={{ width: contentWidth }}>
          <Ruler zoom={zoom} width={contentWidth} onPointerDown={startScrub} />

          {/* video track */}
          <div className="track video" onDragOver={onTrackDragOver} onDragLeave={() => setDropIndex(null)} onDrop={onTrackDrop}>
            {placed.length === 0 && (
              <div className={`track-empty${dropIndex !== null ? ' over' : ''}`}><ImageMultiple24Regular fontSize={18} />Drag photos and videos here</div>
            )}
            {placed.map((p) => {
              const asset = assetsById.get(p.clip.assetId);
              const { left, width } = geometry(p);
              const dragging = drag?.kind === 'move' && drag.clipId === p.clip.id;
              return (
                <div
                  key={p.clip.id}
                  className={`clip${selectedClipId === p.clip.id ? ' selected' : ''}${dragging ? ' dragging' : ''}`}
                  style={{ left, width }}
                  onPointerDown={(e) => beginClipDrag(e, p, 'move')}
                  onDragOver={(e) => { if (e.dataTransfer.types.includes(DND.effect)) { e.preventDefault(); e.stopPropagation(); } }}
                  onDrop={(e) => {
                    const effect = e.dataTransfer.getData(DND.effect);
                    if (effect) { e.preventDefault(); e.stopPropagation(); editor.addEffect(p.clip.id, effect); editor.selectClip(p.clip.id); }
                  }}
                >
                  <ClipStrip asset={asset} width={width} />
                  <span className="clip-label">{asset?.name ?? 'Missing media'} · {formatTime(p.clip.duration, true)}</span>
                  {p.clip.effects.length > 0 && <span className="clip-fx">FX {p.clip.effects.length}</span>}
                  <div className="clip-handle left" onPointerDown={(e) => beginClipDrag(e, p, 'left')} />
                  <div className="clip-handle right" onPointerDown={(e) => beginClipDrag(e, p, 'right')} />
                </div>
              );
            })}
            {placed.slice(1).map((p) => (
              <Seam
                key={`seam-${p.clip.id}`} placed={p} prev={placed[p.index - 1]} zoom={zoom} x={timeToX(p.start)}
                active={activeSeam === p.index}
                onActivate={() => { setActiveSeam(p.index); editor.selectClip(p.clip.id); editor.setPanel('transitions'); }}
                onDropTransition={(t) => editor.setTransition(p.clip.id, t)}
                onRemove={() => editor.setTransition(p.clip.id, undefined)}
              />
            ))}
            {(dropIndex !== null || (drag?.kind === 'move' && drag.dropIndex !== null)) && placed.length > 0 && (
              <div className="drop-marker" style={{ left: timeToX(markerTime(placed, dropIndex ?? (drag as { dropIndex: number }).dropIndex)) }} />
            )}
          </div>

          {/* lyrics track */}
          <div className="track lyrics">
            {project.lyrics && project.lyrics.lines.length > 0
              ? <LyricTrack lines={project.lyrics.lines} zoom={zoom} timeToX={timeToX} />
              : <div className="track-empty" style={{ cursor: 'pointer' }} onClick={() => editor.setPanel('text')}><TextT24Regular fontSize={16} />Add lyrics in the Lyrics panel</div>}
          </div>

          {/* audio track */}
          <div className="track audio"
            onDragOver={(e) => { if (e.dataTransfer.types.includes(DND.asset)) e.preventDefault(); }}
            onDrop={(e) => {
              const id = e.dataTransfer.getData(DND.asset);
              if (id && assetsById.get(id)?.kind === 'audio') editor.setAudio(id);
            }}>
            {song ? <AudioClip asset={song} left={timeToX(project.audio!.offset)} width={song.duration * zoom} /> : (
              <div className="track-empty" style={{ cursor: 'pointer' }} onClick={() => editor.setPanel('media')}><MusicNote224Regular fontSize={16} />Drag your song here</div>
            )}
          </div>

          <Playhead zoom={zoom} scrollRef={scrollRef} />
        </div>
      </div>
    </section>
  );
}

/** Lyric lines as blocks: click to jump there, drag an edge to retime. */
function LyricTrack({ lines, zoom, timeToX }: { lines: LyricLine[]; zoom: number; timeToX: (t: number) => number }) {
  const time = usePlayhead();
  const [edit, setEdit] = useState<{ id: number; edge: 'l' | 'r'; dx: number } | null>(null);
  const activeId = [...lines].reverse().find((l) => time >= l.startTime && time < l.endTime)?.id;

  const beginEdge = (event: ReactPointerEvent, line: LyricLine, edge: 'l' | 'r') => {
    event.stopPropagation();
    const startX = event.clientX;
    let dx = 0;
    const move = (e: PointerEvent) => { dx = e.clientX - startX; setEdit({ id: line.id, edge, dx }); };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setEdit(null);
      const d = dx / zoom;
      if (Math.abs(dx) < 2) return;
      const { updateLyricLine } = useEditor.getState();
      if (edge === 'l') updateLyricLine(line.id, { startTime: Math.min(line.endTime - 0.1, line.startTime + d) });
      else updateLyricLine(line.id, { endTime: Math.max(line.startTime + 0.1, line.endTime + d) });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <>
      {lines.map((line) => {
        let left = timeToX(line.startTime);
        let width = Math.max(2, (line.endTime - line.startTime) * zoom);
        if (edit?.id === line.id) {
          if (edit.edge === 'l') { const d = Math.min(edit.dx, width - 4); left += d; width -= d; }
          else width = Math.max(4, width + edit.dx);
        }
        return (
          <div key={line.id} className={`lyric-block${line.id === activeId ? ' active' : ''}`} style={{ left, width }} title={line.text}
            onPointerDown={(e) => { e.stopPropagation(); player.seek(line.startTime); }}
            onDoubleClick={() => useEditor.getState().setPanel('text')}>
            {line.text || '…'}
            <div className="lh l" onPointerDown={(e) => beginEdge(e, line, 'l')} />
            <div className="lh r" onPointerDown={(e) => beginEdge(e, line, 'r')} />
          </div>
        );
      })}
    </>
  );
}

function markerTime(placed: PlacedClip[], index: number) {
  return index >= placed.length ? placed[placed.length - 1].end : placed[index].start;
}

function Ruler({ zoom, width, onPointerDown }: { zoom: number; width: number; onPointerDown: (e: ReactPointerEvent) => void }) {
  // Pick a label step that keeps labels ~80px+ apart.
  const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
  const major = steps.find((s) => s * zoom >= 80) ?? 600;
  const minor = major / (major >= 10 ? 5 : 2);
  const total = scaleT(width, zoom);
  const ticks = [];
  for (let t = 0; t <= total; t += minor) {
    const isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-6;
    const x = scaleX(t, zoom);
    ticks.push(<div key={`t${t}`} className={`tick${isMajor ? ' major' : ''}`} style={{ left: x }} />);
    if (isMajor) ticks.push(<div key={`l${t}`} className="label" style={{ left: x }}>{formatTime(t)}</div>);
  }
  return <div className="ruler" onPointerDown={onPointerDown}>{ticks}</div>;
}

/** Repeats the asset's thumbnail along the clip, like a film strip. */
function ClipStrip({ asset, width }: { asset: MediaAsset | undefined; width: number }) {
  if (!asset?.thumbnail) return null;
  const tileW = Math.max(30, 64 * (asset.width / Math.max(1, asset.height)));
  const count = Math.min(200, Math.ceil(width / tileW));
  return <div className="clip-strip">{Array.from({ length: count }, (_, i) => <img key={i} src={asset.thumbnail} alt="" draggable={false} style={{ width: tileW }} />)}</div>;
}

function Seam({ placed, prev, zoom, x, active, onActivate, onDropTransition, onRemove }: {
  placed: PlacedClip; prev: PlacedClip; zoom: number; x: number; active: boolean;
  onActivate: () => void; onDropTransition: (t: Transition) => void; onRemove: () => void;
}) {
  const transition = placed.clip.transitionIn;
  const d = effectiveTransitionDuration(transition, prev.clip, placed.clip);
  const [over, setOver] = useState(false);
  return (
    <>
      {transition && d > 0 && <div className="seam-span" style={{ left: x - (d / 2) * zoom, width: d * zoom }} />}
      <Tooltip content={transition ? `${transitionLabel(transition.type)} · ${transition.duration.toFixed(1)}s (right-click to remove)` : 'Add a transition'} relationship="label">
        <button
          className={`seam${transition ? ' has' : ''}${active || over ? ' active' : ''}`}
          style={{ left: x, transform: over ? 'scale(1.25)' : undefined }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onActivate}
          onContextMenu={(e) => { e.preventDefault(); onRemove(); }}
          onDragOver={(e) => { if (e.dataTransfer.types.includes(DND.transition)) { e.preventDefault(); e.stopPropagation(); setOver(true); } }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            setOver(false);
            const raw = e.dataTransfer.getData(DND.transition);
            if (raw) { e.preventDefault(); e.stopPropagation(); onDropTransition(JSON.parse(raw) as Transition); }
          }}
        >
          {transition ? <SlideTransition24Regular fontSize={14} /> : <Add24Regular fontSize={14} />}
        </button>
      </Tooltip>
    </>
  );
}

/**
 * The song with its waveform: of the version you hear, so the mastered one once a master is ready (mastering switches
 * the A/B to it), with a pill to switch back to the original (the same switch as the Audio panel's A/B).
 */
function AudioClip({ asset, left, width }: { asset: MediaAsset; left: number; width: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [peaks, setPeaks] = useState<{ data: Float32Array; mastered: boolean } | null>(null);
  const mastered = useMastering((s) => (s.renderState.status === 'ready' ? s.masteredBuffer : null));
  const showMastered = useMastering((s) => s.previewMode === 'mastered') && !!mastered;

  useEffect(() => {
    let cancelled = false;
    const poll = () => {
      if (cancelled) return;
      const buffer = showMastered ? mastered : player.audio.originalAudioBuffer;
      if (!buffer || Math.abs(buffer.duration - asset.duration) > 0.5) { setTimeout(poll, 150); return; }
      setPeaks({ data: waveformPeaks(buffer), mastered: showMastered });
    };
    poll();
    return () => { cancelled = true; };
  }, [asset, mastered, showMastered]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !peaks) return;
    const w = Math.min(16000, Math.max(1, Math.round(width)));
    const h = 44;
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d')!;
    g.clearRect(0, 0, w, h);
    g.fillStyle = peaks.mastered ? 'rgba(150, 235, 210, 0.9)' : 'rgba(190, 170, 255, 0.85)';
    for (let x = 0; x < w; x++) {
      const v = peaks.data[Math.floor((x / w) * peaks.data.length)];
      const bar = Math.max(1, v * (h - 6));
      g.fillRect(x, (h - bar) / 2, 1, bar);
    }
  }, [peaks, width]);

  return (
    <div className="audio-clip" style={{ left, width }}>
      <canvas ref={canvasRef} />
      <div className="audio-head">
      {mastered && (
        <Tooltip content={showMastered ? 'Showing and playing the master. Click for the original.' : 'Showing and playing the original. Click for the master.'} relationship="description">
          <button className={`wave-mode${showMastered ? ' on' : ''}`} onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); setPreviewMode(showMastered ? 'original' : 'mastered'); }}>
            {showMastered ? 'Mastered' : 'Original'}
          </button>
        </Tooltip>
      )}
      <span className="clip-label">{asset.name}</span>
      </div>
    </div>
  );
}

/** Follows the transport every animation frame without re-rendering React. */
function Playhead({ zoom, scrollRef }: { zoom: number; scrollRef: React.RefObject<HTMLDivElement | null> }) {
  const ref = useRef<HTMLDivElement>(null);
  const playing = usePlaying();
  useEffect(() => {
    let raf = 0;
    const update = () => {
      const t = player.time();
      const x = scaleX(t, zoom);
      if (ref.current) ref.current.style.left = `${x}px`;
      // Keep the playhead in view while playing.
      const el = scrollRef.current;
      if (playing && el && (x > el.scrollLeft + el.clientWidth - 40 || x < el.scrollLeft)) el.scrollLeft = x - 80;
      if (playing) raf = requestAnimationFrame(update);
    };
    update();
    const unsubscribe = player.clock.subscribe(update);
    return () => { cancelAnimationFrame(raf); unsubscribe(); };
  }, [zoom, playing, scrollRef]);
  return <div className="playhead" ref={ref} />;
}
