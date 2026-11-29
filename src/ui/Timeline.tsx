import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Button, Tooltip } from '@fluentui/react-components';
import { ArrowFit24Regular, Cut24Regular, Delete24Regular, ZoomIn24Regular, ZoomOut24Regular, ImageMultiple24Regular, MusicNote224Regular, TextT24Regular, SlideTransition24Regular, Add24Regular, Speaker216Regular, SpeakerMute16Regular } from '@fluentui/react-icons';
import { player, usePlayhead, usePlaying } from '../player/player';
import { waveformPeaks } from '../audio/waveform';
import { setPreviewMode, useMastering } from '../mastering/controller';
import type { LyricLine } from '../types';
import { useEditor } from '../project/store';
import { edgeDurations, formatTime, placeClips, projectDuration, effectiveTransitionDuration } from '../project/timeline';
import { SNAP_PX, snapTargets, snapTime, type SnapSources } from '../project/snap';
import { DND, transitionLabel } from '../project/transitions';
import { MIN_CLIP_DURATION, type MediaAsset, type PlacedClip, type Transition } from '../project/types';
import { deleteSelection, splitAtPlayhead } from './commands';
import { importAndAdd } from './SidePanel';
import { STRIP_HEIGHT, filmstripFor } from '../render/filmstrip';
import { TIMELINE_ORIGIN, clientToContentX, scrollToKeep, timeToX as scaleX, xToTime as scaleT } from './timelineScale';

type Drag =
  /** `ids`: every clip that moves (the selection when the grabbed clip is part of it). */
  | { kind: 'move'; clipId: string; ids: string[]; startX: number; dx: number; dropIndex: number | null }
  /** `delta`: seconds the dragged edge has moved (snapped). */
  | { kind: 'trim'; clipId: string; edge: 'left' | 'right'; startX: number; delta: number };

export function Timeline() {
  const project = useEditor((s) => s.project);
  const zoom = useEditor((s) => s.zoom);
  const selectedClipIds = useEditor((s) => s.selectedClipIds);
  const selected = useMemo(() => new Set(selectedClipIds), [selectedClipIds]);
  const selectedCount = project.clips.filter((clip) => selected.has(clip.id)).length;
  const editor = useEditor.getState();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [activeSeam, setActiveSeam] = useState<number | null>(null);
  const transitionEdge = useEditor((s) => s.transitionEdge);
  /** Time a drag is snapped to, drawn as the snap line. */
  const [snapLine, setSnapLine] = useState<number | null>(null);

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

  // ---- snapping (hold Alt to drag freely)
  const songEnd = () => {
    const { project: p } = useEditor.getState();
    const asset = p.audio && p.assets.find((a) => a.id === p.audio!.assetId);
    return asset ? p.audio!.offset + asset.duration : undefined;
  };
  const targets = (extra: Partial<SnapSources> = {}) =>
    snapTargets({ placed, lyrics: useEditor.getState().project.lyrics?.lines, songEnd: songEnd(), ...extra });
  /** Snaps a time to `list` unless Alt is held, and shows or hides the snap line. */
  const snapTo = (time: number, list: number[], free: boolean) => {
    const snapped = free ? { time, target: null } : snapTime(time, list, SNAP_PX / zoom);
    setSnapLine(snapped.target);
    return snapped.time;
  };

  // ---- scrubbing (the playhead snaps to cuts, lyric starts and the song's end)
  const scrubTime = (e: { clientX: number; altKey: boolean }, list: number[]) => snapTo(xToTime(e.clientX), list, e.altKey);
  const startScrub = (event: ReactPointerEvent) => {
    if (event.button !== 0) return;
    player.pause();
    const list = targets();
    player.seek(scrubTime(event, list));
    const move = (e: PointerEvent) => player.seek(scrubTime(e, list));
    const up = () => { setSnapLine(null); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // ---- clip move / trim (previewed locally, committed once on release)
  const beginClipDrag = (event: ReactPointerEvent, p: PlacedClip, kind: 'move' | 'left' | 'right') => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const id = p.clip.id;
    // Ctrl+click adds or removes a clip, Shift+click selects a range; neither starts a drag.
    if (kind === 'move' && (event.ctrlKey || event.metaKey)) { editor.toggleClipSelection(id); return; }
    if (kind === 'move' && event.shiftKey) { editor.selectClipRange(id); return; }
    // Grabbing a clip that's part of a multi-selection moves them all; a plain click (no drag) selects just it.
    const group = useEditor.getState().selectedClipIds;
    const inGroup = kind === 'move' && group.length > 1 && group.includes(id);
    if (inGroup) editor.setSelection(group, id);
    else editor.selectClip(id);
    const startX = event.clientX;
    let current: Drag = kind === 'move'
      ? { kind: 'move', clipId: id, ids: inGroup ? group : [id], startX, dx: 0, dropIndex: null }
      : { kind: 'trim', clipId: p.clip.id, edge: kind, startX, delta: 0 };
    // A trimmed edge snaps to the playhead, lyric starts, the song's end and the cuts before this clip (later cuts
    // slide with the trim on the magnetic track). A moved clip can only land on a cut: its drop marker shows where.
    const edgeTargets = kind === 'move' ? [] : targets({ playhead: player.time(), cutsUpTo: p.start });
    const edgeStart = kind === 'right' ? p.end : p.start;
    let moved = false;
    const move = (e: PointerEvent) => {
      const dx = e.clientX - startX;
      if (!moved && Math.abs(dx) < 4) return;
      moved = true;
      if (current.kind === 'move') {
        const dropIndex = insertionIndex(xToTime(e.clientX));
        current = { ...current, dx, dropIndex };
        setSnapLine(markerTime(placed, dropIndex));
      } else {
        const delta = snapTo(edgeStart + dx / zoom, edgeTargets, e.altKey) - edgeStart;
        current = { ...current, delta: clampTrim(p, current.edge, delta) };
        if (current.delta !== delta) setSnapLine(null);
      }
      setDrag(current);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDrag(null);
      setSnapLine(null);
      if (!moved) {
        if (inGroup) editor.selectClip(id);
        if (kind === 'move') player.seek(snapTo(xToTime(startX), targets(), event.altKey));
        setSnapLine(null);
        return;
      }
      const state = useEditor.getState();
      if (current.kind === 'move' && current.dropIndex !== null) state.moveClips(current.ids, current.dropIndex);
      else if (current.kind === 'trim') {
        const delta = current.delta;
        if (current.edge === 'right') state.setClipDuration(current.clipId, p.clip.duration + delta);
        else state.trimClipStart(current.clipId, delta);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** The same limits the store applies: at least MIN_CLIP_DURATION, and video can't run past either end of its source. */
  const clampTrim = (p: PlacedClip, edge: 'left' | 'right', delta: number) => {
    const asset = useEditor.getState().project.assets.find((a) => a.id === p.clip.assetId);
    const isVideo = asset?.kind === 'video';
    if (edge === 'right') {
      const max = isVideo ? asset.duration - p.clip.inPoint : Infinity;
      return Math.max(MIN_CLIP_DURATION, Math.min(max, p.clip.duration + delta)) - p.clip.duration;
    }
    return Math.max(isVideo ? -p.clip.inPoint : -Infinity, Math.min(p.clip.duration - MIN_CLIP_DURATION, delta));
  };

  // While a right edge is trimmed, the clips after it slide with it, as they will on release (magnetic track).
  const trimmedIndex = drag?.kind === 'trim' && drag.edge === 'right' ? placed.findIndex((p) => p.clip.id === drag.clipId) : -1;
  const ripple = (p: PlacedClip) => (trimmedIndex >= 0 && p.index > trimmedIndex && drag?.kind === 'trim' ? drag.delta * zoom : 0);

  /** In-point the filmstrip shows from, following a left trim in progress. */
  const stripInPoint = (p: PlacedClip) =>
    p.clip.inPoint + (drag?.kind === 'trim' && drag.edge === 'left' && drag.clipId === p.clip.id ? drag.delta : 0);

  // Clip geometry including an in-progress trim.
  const geometry = (p: PlacedClip) => {
    let left = timeToX(p.start) + ripple(p);
    let width = p.clip.duration * zoom;
    if (drag?.kind === 'trim' && drag.clipId === p.clip.id) {
      const dx = drag.delta * zoom;
      if (drag.edge === 'right') width += dx;
      else { left += dx; width -= dx; }
    }
    return { left, width };
  };

  // ---- box selection: drag from any empty spot; clips under the box's span are selected once it reaches the video
  // track. Ctrl or Shift adds to the selection. A click on an empty spot clears it.
  const contentRef = useRef<HTMLDivElement>(null);
  const videoTrackRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const beginBox = (event: ReactPointerEvent) => {
    const target = event.target as HTMLElement;
    const empty = target === event.currentTarget || target === contentRef.current || target.classList.contains('track');
    if (event.button !== 0 || !empty) return;
    const el = scrollRef.current!;
    const point = (e: { clientX: number; clientY: number }) => {
      const rect = contentRef.current!.getBoundingClientRect();
      return { x: clientToContentX(e.clientX, el.getBoundingClientRect().left, el.scrollLeft), y: e.clientY - rect.top };
    };
    const start = point(event);
    const additive = event.ctrlKey || event.metaKey || event.shiftKey;
    const initial = additive ? useEditor.getState().selectedClipIds : [];
    let moved = false;
    const move = (e: PointerEvent) => {
      const at = point(e);
      if (!moved && Math.hypot(at.x - start.x, at.y - start.y) < 4) return;
      moved = true;
      setBox({ x0: start.x, y0: start.y, x1: at.x, y1: at.y });
      const track = videoTrackRef.current!;
      const [top, bottom] = [Math.min(start.y, at.y), Math.max(start.y, at.y)];
      const hitsTrack = bottom >= track.offsetTop && top <= track.offsetTop + track.offsetHeight;
      const [t0, t1] = [scaleT(Math.min(start.x, at.x), zoom), scaleT(Math.max(start.x, at.x), zoom)];
      const inBox = hitsTrack ? placed.filter((p) => p.end > t0 && p.start < t1).map((p) => p.clip.id) : [];
      editor.setSelection([...initial, ...inBox]);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setBox(null);
      if (!moved && !additive) editor.selectClip(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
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
        <Tooltip content={selectedCount > 1 ? `Delete ${selectedCount} clips (Del)` : 'Delete selected clip (Del)'} relationship="label">
          <Button appearance="subtle" icon={<Delete24Regular />} disabled={!selectedCount} onClick={deleteSelection} />
        </Tooltip>
        {selectedCount > 1 && <span className="selection-count">{selectedCount} clips selected</span>}
        <div className="spacer" />
        <Tooltip content="Zoom out" relationship="label"><Button appearance="subtle" icon={<ZoomOut24Regular />} onClick={() => zoomBy(1 / 1.4)} /></Tooltip>
        <Tooltip content="Zoom in" relationship="label"><Button appearance="subtle" icon={<ZoomIn24Regular />} onClick={() => zoomBy(1.4)} /></Tooltip>
        <Tooltip content="Zoom to fit" relationship="label"><Button appearance="subtle" icon={<ArrowFit24Regular />} onClick={fit} /></Tooltip>
      </div>
      <div className="timeline-scroll" ref={scrollRef} onPointerDown={beginBox}>
        <div className="timeline-content" ref={contentRef} style={{ width: contentWidth }}>
          <Ruler zoom={zoom} width={contentWidth} scrollRef={scrollRef} onPointerDown={startScrub} />

          {/* video track */}
          <div className="track video" ref={videoTrackRef} onDragOver={onTrackDragOver} onDragLeave={() => setDropIndex(null)} onDrop={onTrackDrop}>
            {placed.length === 0 && (
              <div className={`track-empty${dropIndex !== null ? ' over' : ''}`}><ImageMultiple24Regular fontSize={18} />Drag photos and videos here</div>
            )}
            {placed.map((p) => {
              const asset = assetsById.get(p.clip.assetId);
              const { left, width } = geometry(p);
              const dragging = drag?.kind === 'move' && drag.ids.includes(p.clip.id);
              return (
                <div
                  key={p.clip.id}
                  className={`clip${selected.has(p.clip.id) ? ' selected' : ''}${dragging ? ' dragging' : ''}`}
                  style={{ left, width }}
                  onPointerDown={(e) => beginClipDrag(e, p, 'move')}
                  onDragOver={(e) => { if (e.dataTransfer.types.includes(DND.effect)) { e.preventDefault(); e.stopPropagation(); } }}
                  onDrop={(e) => {
                    const effect = e.dataTransfer.getData(DND.effect);
                    if (effect) { e.preventDefault(); e.stopPropagation(); editor.addEffect(p.clip.id, effect); editor.selectClip(p.clip.id); }
                  }}
                >
                  {asset?.kind === 'video' && !asset.missing
                    ? <VideoStrip asset={asset} inPoint={stripInPoint(p)} width={width} zoom={zoom} scrollRef={scrollRef} />
                    : <ClipStrip asset={asset} width={width} />}
                  <span className="clip-label">{asset?.name ?? 'Missing media'} · {formatTime(p.clip.duration, true)}</span>
                  {p.clip.effects.length > 0 && <span className="clip-fx">FX {p.clip.effects.length}</span>}
                  {asset?.kind === 'video' && (
                    <Tooltip content={p.clip.muted ? "Clip's sound is off. Click to turn it on (M)" : "Turn off this clip's sound (M)"} relationship="label">
                      <button className={`clip-mute${p.clip.muted ? ' on' : ''}`} onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          // Part of a multi-selection: the whole selection follows this clip.
                          const ids = selected.has(p.clip.id) && selected.size > 1 ? [...selected] : [p.clip.id];
                          editor.setClipsMuted(ids, !p.clip.muted);
                        }}>
                        {p.clip.muted ? <SpeakerMute16Regular /> : <Speaker216Regular />}
                      </button>
                    </Tooltip>
                  )}
                  <div className="clip-handle left" onPointerDown={(e) => beginClipDrag(e, p, 'left')} />
                  <div className="clip-handle right" onPointerDown={(e) => beginClipDrag(e, p, 'right')} />
                </div>
              );
            })}
            {placed.slice(1).map((p) => (
              <Seam
                key={`seam-${p.clip.id}`} placed={p} prev={placed[p.index - 1]} zoom={zoom} x={timeToX(p.start) + ripple(p)}
                active={activeSeam === p.index}
                onActivate={() => { setActiveSeam(p.index); editor.selectClip(p.clip.id); editor.setPanel('transitions'); }}
                onDropTransition={(t) => editor.setTransition(p.clip.id, t)}
                onRemove={() => editor.setTransition(p.clip.id, undefined)}
              />
            ))}
            {placed.length > 0 && (() => {
              const edges = edgeDurations(placed, project);
              const end = placed[placed.length - 1].end;
              const endShift = trimmedIndex >= 0 && drag?.kind === 'trim' ? drag.delta * zoom : 0;
              const open = (edge: 'intro' | 'outro') => { editor.selectClip(null); editor.setTransitionEdge(edge); editor.setPanel('transitions'); };
              return (
                <>
                  <EdgeSeam edge="intro" x={timeToX(0)} span={edges.intro * zoom} transition={project.intro} active={transitionEdge === 'intro'}
                    onActivate={() => open('intro')} onDropTransition={(t) => editor.setEdgeTransition('intro', t)} onRemove={() => editor.setEdgeTransition('intro', undefined)} />
                  <EdgeSeam edge="outro" x={timeToX(end) + endShift} span={edges.outro * zoom} transition={project.outro} active={transitionEdge === 'outro'}
                    onActivate={() => open('outro')} onDropTransition={(t) => editor.setEdgeTransition('outro', t)} onRemove={() => editor.setEdgeTransition('outro', undefined)} />
                </>
              );
            })()}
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
          {snapLine !== null && <div className="snap-line" style={{ left: timeToX(snapLine) }} />}
          {box && <div className="select-box" style={{ left: Math.min(box.x0, box.x1), top: Math.min(box.y0, box.y1), width: Math.abs(box.x1 - box.x0), height: Math.abs(box.y1 - box.y0) }} />}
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

/**
 * Ticks and labels for the part of the timeline on screen (plus a screen either side), so zooming into a long song
 * doesn't build thousands of tick elements. The window moves in whole-screen steps, so scrolling rarely re-renders.
 */
/**
 * Ticks and labels for the part of the timeline on screen (plus a screen either side), so zooming into a long song
 * doesn't build thousands of tick elements. The window is kept in seconds and moves in half-screen steps, so it stays
 * valid through a zoom step (which keeps the time under the pointer in place) and scrolling rarely re-renders it.
 */
function Ruler({ zoom, width, scrollRef, onPointerDown }: {
  zoom: number; width: number; scrollRef: React.RefObject<HTMLDivElement | null>; onPointerDown: (e: ReactPointerEvent) => void;
}) {
  const [viewStart, setViewStart] = useState(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => {
      const z = useEditor.getState().zoom;
      const half = Math.max(200, el.clientWidth) / z / 2;
      setViewStart(Math.floor(scaleT(el.scrollLeft, z) / half) * half);
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => { el.removeEventListener('scroll', update); window.removeEventListener('resize', update); };
  }, [scrollRef]);

  // Pick a label step that keeps labels ~80px+ apart.
  const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
  const major = steps.find((s) => s * zoom >= 80) ?? 600;
  const minor = major / (major >= 10 ? 5 : 2);
  const span = Math.max(200, scrollRef.current?.clientWidth ?? 2000) / zoom;
  const from = Math.max(0, Math.floor((viewStart - span) / major) * major);
  const to = Math.min(scaleT(width, zoom), viewStart + 2.5 * span);
  const ticks = [];
  for (let i = Math.round(from / minor); i * minor <= to; i++) {
    const t = i * minor;
    const isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-6;
    const x = scaleX(t, zoom);
    ticks.push(<div key={`t${t}`} className={`tick${isMajor ? ' major' : ''}`} style={{ left: x }} />);
    if (isMajor) ticks.push(<div key={`l${t}`} className="label" style={{ left: x }}>{formatTime(t)}</div>);
  }
  return <div className="ruler" onPointerDown={onPointerDown}>{ticks}</div>;
}

/** Photos: the thumbnail repeated along the clip. */
function ClipStrip({ asset, width }: { asset: MediaAsset | undefined; width: number }) {
  if (!asset?.thumbnail) return null;
  const tileW = Math.max(30, 64 * (asset.width / Math.max(1, asset.height)));
  const count = Math.min(200, Math.ceil(width / tileW));
  return <div className="clip-strip">{Array.from({ length: count }, (_, i) => <img key={i} src={asset.thumbnail} alt="" draggable={false} style={{ width: tileW }} />)}</div>;
}

/**
 * Video: frames from the clip's own span (they follow trims), one per tile, drawn into a canvas that only covers the
 * part of the clip on screen and redraws itself on scroll without re-rendering the timeline.
 */
function VideoStrip({ asset, inPoint, width, zoom, scrollRef }: {
  asset: MediaAsset; inPoint: number; width: number; zoom: number; scrollRef: React.RefObject<HTMLDivElement | null>;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strip = useMemo(() => filmstripFor(asset.url, asset.duration, asset.width, asset.height), [asset.url, asset.duration, asset.width, asset.height]);
  const fallback = useMemo(() => { if (!asset.thumbnail) return null; const img = new Image(); img.src = asset.thumbnail; return img; }, [asset.thumbnail]);

  useEffect(() => {
    const box = boxRef.current;
    const canvas = canvasRef.current;
    const scroller = scrollRef.current;
    if (!box || !canvas || !scroller) return;
    let raf = 0;
    const draw = () => {
      raf = 0;
      const clip = box.getBoundingClientRect();
      const view = scroller.getBoundingClientRect();
      const margin = 200;
      const x0 = Math.max(0, Math.floor(view.left - margin - clip.left));
      const x1 = Math.min(width, Math.ceil(view.right + margin - clip.left));
      const visible = Math.max(0, x1 - x0);
      const dpr = window.devicePixelRatio || 1;
      canvas.style.left = `${x0}px`;
      canvas.style.width = `${visible}px`;
      const w = Math.max(1, Math.round(visible * dpr));
      const h = Math.round(STRIP_HEIGHT * dpr);
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      const g = canvas.getContext('2d')!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, visible, STRIP_HEIGHT);
      if (!visible) return;
      // Tiles are anchored to the clip's start, so they stay put while scrolling; each shows the source frame at its
      // middle, from the clip's in-point.
      const tile = strip.frameWidth;
      const last = Math.max(0, asset.duration - 0.05);
      for (let k = Math.floor(x0 / tile); k * tile < x1; k++) {
        const time = Math.min(last, inPoint + ((k + 0.5) * tile) / zoom);
        const frame = strip.frameAt(time) ?? (fallback?.complete ? fallback : undefined);
        if (frame) g.drawImage(frame, k * tile - x0, 0, tile, STRIP_HEIGHT);
      }
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(draw); };
    // Scroll events already arrive once per frame, so they draw straight away.
    const onScroll = () => { cancelAnimationFrame(raf); draw(); };
    draw();
    const unsubscribe = strip.subscribe(schedule);
    scroller.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', schedule);
    fallback?.addEventListener('load', schedule);
    return () => {
      cancelAnimationFrame(raf);
      unsubscribe();
      scroller.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', schedule);
      fallback?.removeEventListener('load', schedule);
    };
  }, [strip, fallback, inPoint, width, zoom, asset.duration, scrollRef]);

  return <div className="clip-strip" ref={boxRef}><canvas ref={canvasRef} className="film" /></div>;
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

/** The start or end of the video: a transition from or to black. */
function EdgeSeam({ edge, x, span, transition, active, onActivate, onDropTransition, onRemove }: {
  edge: 'intro' | 'outro'; x: number; span: number; transition: Transition | undefined; active: boolean;
  onActivate: () => void; onDropTransition: (t: Transition) => void; onRemove: () => void;
}) {
  const [over, setOver] = useState(false);
  const where = edge === 'intro' ? 'Start of the video: transition from black' : 'End of the video: transition to black';
  return (
    <>
      {transition && span > 0 && <div className="seam-span" style={{ left: edge === 'intro' ? x : x - span, width: span }} />}
      <Tooltip content={transition ? `${where} · ${transitionLabel(transition.type)} ${transition.duration.toFixed(1)}s (right-click to remove)` : `${where} (add one)`} relationship="label">
        <button
          className={`seam edge ${edge}${transition ? ' has' : ''}${active || over ? ' active' : ''}`}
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
