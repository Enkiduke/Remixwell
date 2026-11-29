import { create } from 'zustand';
import { getEffect } from '../effects/registry';
import { defaultParams, makeEffect } from '../effects/stack';
import type { EffectInstance, ParamValue } from '../effects/types';
import { DEFAULT_LYRIC_STYLE } from '../lyrics/defaultStyle';
import type { ImportedGoogleFont } from '../fonts/googleFonts';
import type { LyricLine, LyricsData, LyricStyle } from '../types';
import {
  DEFAULT_IMAGE_DURATION, DEFAULT_TRANSFORM, MIN_CLIP_DURATION,
  type MediaAsset, type Project, type Transition, type VideoClip,
} from './types';

export type PanelId = 'media' | 'effects' | 'transitions' | 'text' | 'audio' | 'export';

let idCounter = 0;
export const newId = (prefix: string) => `${prefix}_${Date.now().toString(36)}${(idCounter++).toString(36)}`;

export function emptyProject(): Project {
  return {
    version: 1,
    name: 'Untitled video',
    settings: { width: 1920, height: 1080, fps: 30 },
    assets: [],
    clips: [],
    effects: [],
    audio: null,
    lyrics: null,
    lyricStyle: DEFAULT_LYRIC_STYLE,
    fonts: [],
    audioBalance: 0,
  };
}

const HISTORY_LIMIT = 100;

interface EditorState {
  project: Project;
  /** Where the project was last saved or opened from (desktop app). */
  projectPath: string | null;
  /** The project as last saved; anything else means there are unsaved changes. */
  savedProject: Project;
  past: Project[];
  future: Project[];
  /** The clip the properties panel shows: the last one clicked. Always one of `selectedClipIds` (or null). */
  selectedClipId: string | null;
  /** Every selected clip (Ctrl/Shift+click or a box on the timeline). */
  selectedClipIds: string[];
  /** Whether the project-wide effects layer is focused in Properties / Effects panels. */
  effectsLayerSelected: boolean;
  panel: PanelId;
  panelOpen: boolean;
  /** Pixels per second on the timeline. */
  zoom: number;

  setPanel(panel: PanelId): void;
  loadProject(project: Project, path: string | null): void;
  newProject(): void;
  markSaved(path: string | null): void;
  setPanelOpen(open: boolean): void;
  /** Selects just this clip (or nothing). */
  selectClip(id: string | null): void;
  /** Focuses the project-wide effects layer (clears clip selection). */
  selectEffectsLayer(): void;
  /** Replaces the selection; `primary` defaults to the last id. */
  setSelection(ids: string[], primary?: string | null): void;
  /** Ctrl+click: adds or removes one clip. */
  toggleClipSelection(id: string): void;
  /** Shift+click: every clip from the last-clicked one to this one, in timeline order. */
  selectClipRange(id: string): void;
  setZoom(zoom: number): void;
  undo(): void;
  redo(): void;
  rename(name: string): void;
  setResolution(width: number, height: number): void;

  addAssets(assets: MediaAsset[]): void;
  /** Swaps in new versions of existing assets (same ids), e.g. relinked files. */
  replaceAssets(assets: MediaAsset[]): void;
  removeAsset(id: string): void;
  /** Appends (or inserts) a clip of the asset; audio assets become the song instead. */
  addToTimeline(assetId: string, index?: number): void;
  removeClip(id: string): void;
  /** Removes several clips in one undo step (the track closes up). */
  removeClips(ids: string[]): void;
  moveClip(id: string, toIndex: number): void;
  /**
   * Moves several clips together, in their timeline order, to the slot before the clip now at `toIndex` (or the end).
   * They end up next to each other.
   */
  moveClips(ids: string[], toIndex: number): void;
  splitClip(id: string, clipTime: number): void;
  setClipDuration(id: string, duration: number): void;
  /** Moves the clip's start by `delta` seconds (trim from the left). */
  trimClipStart(id: string, delta: number): void;
  updateClip(id: string, patch: Partial<VideoClip>): void;
  /**
   * Inserts copies of `clips` at `index` (new ids, effects copied; framing, volume and transition kept) as one undo
   * step, and selects them. Clips whose media is no longer in the project are skipped. Returns the new ids.
   */
  insertClipCopies(clips: VideoClip[], index: number): string[];
  /** Copies the given clips in place, right after the last of them. */
  duplicateClips(ids: string[]): string[];
  setTransition(clipId: string, transition: Transition | undefined): void;
  setTransitionAll(transition: Transition | undefined): void;
  /** Transition from black at the start of the video, or to black at its end (undefined removes it). */
  setEdgeTransition(edge: 'intro' | 'outro', transition: Transition | undefined): void;
  /** Which start/end transition the Transitions panel's tiles apply to (set by clicking it on the timeline). */
  transitionEdge: 'intro' | 'outro' | null;
  setTransitionEdge(edge: 'intro' | 'outro' | null): void;
  /** Mutes or unmutes the clips' own sound, in one undo step. */
  setClipsMuted(ids: string[], muted: boolean): void;

  addEffect(clipId: string | null, type: string): void;
  setEffectParam(clipId: string | null, effectId: string, key: string, value: ParamValue): void;
  toggleEffect(clipId: string | null, effectId: string): void;
  removeEffect(clipId: string | null, effectId: string): void;
  moveEffect(clipId: string | null, effectId: string, toIndex: number): void;
  resetEffect(clipId: string | null, effectId: string): void;
  /** Copies one clip's effect stack onto every other clip. */
  applyEffectsToAll(clipId: string): void;

  setLyrics(lyrics: LyricsData | null): void;
  updateLyricLine(id: number, patch: Partial<LyricLine>): void;
  removeLyricLine(id: number): void;
  /** Inserts an empty line after `afterId` (or at the end). */
  insertLyricLine(afterId?: number): void;
  setLyricStyle(style: LyricStyle, mergeKey?: string): void;
  addFonts(fonts: ImportedGoogleFont[]): void;

  setAudio(assetId: string | null): void;
  setAudioVolume(volume: number): void;
  setAudioBalance(balance: number): void;
}

const assetOf = (project: Project, id: string) => project.assets.find((asset) => asset.id === id);

/** Longest a clip may be: images are unlimited, video is limited by the source after the in-point. */
function maxDuration(project: Project, clip: VideoClip) {
  const asset = assetOf(project, clip.assetId);
  if (!asset || asset.kind !== 'video') return Infinity;
  return Math.max(MIN_CLIP_DURATION, asset.duration - clip.inPoint);
}

export const useEditor = create<EditorState>((set, get) => {
  let lastMerge = { key: '', at: 0 };
  /**
   * Applies an undoable change to the project. Changes sharing a `mergeKey` within a second (one slider drag) collapse
   * into a single undo step.
   */
  const commit = (recipe: (project: Project) => Project, mergeKey?: string) => {
    const { project, past } = get();
    const next = recipe(project);
    if (next === project) return;
    const now = performance.now();
    const merge = !!mergeKey && mergeKey === lastMerge.key && now - lastMerge.at < 1000 && past.length > 0;
    lastMerge = { key: mergeKey ?? '', at: now };
    set({ project: next, past: merge ? past : [...past.slice(-HISTORY_LIMIT + 1), project], future: [] });
  };
  /** Selection state for these ids (primary: `primary` if given and selected, else the last). */
  const selection = (ids: string[], primary?: string | null) => {
    const unique = [...new Set(ids)];
    return { selectedClipIds: unique, selectedClipId: primary && unique.includes(primary) ? primary : unique[unique.length - 1] ?? null, effectsLayerSelected: false };
  };
  /** Drops clips that no longer exist from the selection. */
  const pruneSelection = () => {
    const { project, selectedClipIds, selectedClipId } = get();
    const live = selectedClipIds.filter((id) => project.clips.some((clip) => clip.id === id));
    if (live.length !== selectedClipIds.length) set(selection(live, selectedClipId));
  };
  const mapClip = (id: string, fn: (clip: VideoClip, project: Project) => VideoClip, mergeKey?: string) =>
    commit((project) => ({ ...project, clips: project.clips.map((clip) => (clip.id === id ? fn(clip, project) : clip)) }), mergeKey);
  const mapEffects = (clipId: string | null, fn: (effects: EffectInstance[]) => EffectInstance[], mergeKey?: string) => {
    if (clipId === null) commit((project) => ({ ...project, effects: fn(project.effects) }), mergeKey);
    else mapClip(clipId, (clip) => ({ ...clip, effects: fn(clip.effects) }), mergeKey);
  };

  const initial = emptyProject();
  return {
    project: initial,
    projectPath: null,
    savedProject: initial,
    past: [],
    future: [],
    selectedClipId: null,
    selectedClipIds: [],
    effectsLayerSelected: false,
    panel: 'media',
    panelOpen: true,
    zoom: 40,

    setPanel: (panel) => set({ panel, panelOpen: true }),
    loadProject: (project, path) => set({ project, savedProject: project, projectPath: path, past: [], future: [], ...selection([]) }),
    newProject: () => { const project = emptyProject(); set({ project, savedProject: project, projectPath: null, past: [], future: [], ...selection([]) }); },
    markSaved: (path) => set((s) => ({ savedProject: s.project, projectPath: path ?? s.projectPath })),
    setPanelOpen: (panelOpen) => set({ panelOpen }),
    selectClip: (id) => set({ ...selection(id ? [id] : []), transitionEdge: null }),
    selectEffectsLayer: () => set({ ...selection([]), effectsLayerSelected: true, transitionEdge: null }),
    setSelection: (ids, primary) => set(selection(ids, primary)),
    toggleClipSelection: (id) => {
      const { selectedClipIds } = get();
      set(selectedClipIds.includes(id) ? selection(selectedClipIds.filter((x) => x !== id)) : selection([...selectedClipIds, id]));
    },
    selectClipRange: (id) => {
      const { project, selectedClipId } = get();
      const ids = project.clips.map((clip) => clip.id);
      const from = selectedClipId ? ids.indexOf(selectedClipId) : -1;
      const to = ids.indexOf(id);
      if (to < 0) return;
      if (from < 0) { set(selection([id])); return; }
      // Keep the anchor as the primary clip so a further Shift+click extends from the same place.
      set(selection(ids.slice(Math.min(from, to), Math.max(from, to) + 1), selectedClipId));
    },
    setZoom: (zoom) => set({ zoom: Math.max(4, Math.min(400, zoom)) }),
    undo: () => {
      const { past, project, future } = get();
      if (past.length === 0) return;
      lastMerge = { key: '', at: 0 };
      set({ project: past[past.length - 1], past: past.slice(0, -1), future: [project, ...future] });
      pruneSelection();
    },
    redo: () => {
      const { past, project, future } = get();
      if (future.length === 0) return;
      lastMerge = { key: '', at: 0 };
      set({ project: future[0], past: [...past, project], future: future.slice(1) });
      pruneSelection();
    },
    rename: (name) => commit((p) => ({ ...p, name }), 'rename'),
    setResolution: (width, height) => commit((p) => ({ ...p, settings: { ...p.settings, width, height } })),

    addAssets: (assets) => commit((p) => ({ ...p, assets: [...p.assets, ...assets] })),
    replaceAssets: (assets) => commit((p) => ({ ...p, assets: p.assets.map((a) => assets.find((b) => b.id === a.id) ?? a) })),
    removeAsset: (id) => {
      commit((p) => ({
        ...p,
        assets: p.assets.filter((asset) => asset.id !== id),
        clips: p.clips.filter((clip) => clip.assetId !== id),
        audio: p.audio?.assetId === id ? null : p.audio,
      }));
      pruneSelection();
    },
    addToTimeline: (assetId, index) => {
      const asset = assetOf(get().project, assetId);
      if (!asset) return;
      if (asset.kind === 'audio') { get().setAudio(assetId); return; }
      const clip: VideoClip = {
        id: newId('clip'),
        assetId,
        duration: asset.kind === 'video' ? asset.duration : DEFAULT_IMAGE_DURATION,
        inPoint: 0,
        transform: { ...DEFAULT_TRANSFORM },
        effects: [],
      };
      commit((p) => {
        const clips = [...p.clips];
        clips.splice(index ?? clips.length, 0, clip);
        return { ...p, clips };
      });
      set(selection([clip.id]));
    },
    removeClip: (id) => get().removeClips([id]),
    removeClips: (ids) => {
      commit((p) => {
        const clips = p.clips.filter((clip) => !ids.includes(clip.id));
        return clips.length === p.clips.length ? p : { ...p, clips };
      });
      pruneSelection();
    },
    moveClips: (ids, toIndex) => commit((p) => {
      const moving = p.clips.filter((clip) => ids.includes(clip.id));
      if (!moving.length) return p;
      const before = p.clips.slice(0, Math.max(0, toIndex)).filter((clip) => ids.includes(clip.id)).length;
      const rest = p.clips.filter((clip) => !ids.includes(clip.id));
      const clips = [...rest];
      clips.splice(Math.max(0, Math.min(rest.length, toIndex - before)), 0, ...moving);
      return clips.every((clip, i) => clip === p.clips[i]) ? p : { ...p, clips };
    }),
    moveClip: (id, toIndex) => commit((p) => {
      const from = p.clips.findIndex((clip) => clip.id === id);
      if (from < 0) return p;
      const clips = [...p.clips];
      const [clip] = clips.splice(from, 1);
      const target = Math.max(0, Math.min(clips.length, toIndex > from ? toIndex - 1 : toIndex));
      if (target === from) return p;
      clips.splice(target, 0, clip);
      return { ...p, clips };
    }),
    splitClip: (id, clipTime) => {
      const right: { id?: string } = {};
      commit((p) => {
        const index = p.clips.findIndex((clip) => clip.id === id);
        const clip = p.clips[index];
        if (!clip || clipTime < MIN_CLIP_DURATION || clip.duration - clipTime < MIN_CLIP_DURATION) return p;
        const asset = assetOf(p, clip.assetId);
        const left: VideoClip = { ...clip, duration: clipTime };
        const second: VideoClip = {
          ...clip,
          id: newId('clip'),
          duration: clip.duration - clipTime,
          inPoint: asset?.kind === 'video' ? clip.inPoint + clipTime : 0,
          effects: clip.effects.map((effect) => ({ ...effect, id: newId('fx'), params: { ...effect.params } })),
          transitionIn: undefined,
        };
        right.id = second.id;
        const clips = [...p.clips];
        clips.splice(index, 1, left, second);
        return { ...p, clips };
      });
      if (right.id) set(selection([right.id]));
    },
    setClipDuration: (id, duration) => mapClip(id, (clip, p) => ({
      ...clip, duration: Math.max(MIN_CLIP_DURATION, Math.min(maxDuration(p, clip), duration)),
    }), `dur:${id}`),
    trimClipStart: (id, delta) => mapClip(id, (clip, p) => {
      const asset = assetOf(p, clip.assetId);
      const isVideo = asset?.kind === 'video';
      // Video can't start before its first frame; images can grow freely.
      const minDelta = isVideo ? -clip.inPoint : -Infinity;
      const d = Math.max(minDelta, Math.min(clip.duration - MIN_CLIP_DURATION, delta));
      return { ...clip, inPoint: isVideo ? clip.inPoint + d : 0, duration: clip.duration - d };
    }),
    insertClipCopies: (clips, index) => {
      const p = get().project;
      const copies = clips.filter((clip) => assetOf(p, clip.assetId)).map(cloneClip);
      if (!copies.length) return [];
      commit((project) => {
        const next = [...project.clips];
        next.splice(Math.max(0, Math.min(next.length, index)), 0, ...copies);
        return { ...project, clips: next };
      });
      set(selection(copies.map((clip) => clip.id)));
      return copies.map((clip) => clip.id);
    },
    duplicateClips: (ids) => {
      const { clips } = get().project;
      const chosen = clips.filter((clip) => ids.includes(clip.id));
      if (!chosen.length) return [];
      const after = Math.max(...chosen.map((clip) => clips.indexOf(clip))) + 1;
      return get().insertClipCopies(chosen, after);
    },
    updateClip: (id, patch) => mapClip(id, (clip) => ({ ...clip, ...patch }), `clip:${id}:${Object.keys(patch).join()}`),
    setTransition: (clipId, transition) => mapClip(clipId, (clip) => ({ ...clip, transitionIn: transition }), transition ? `tr:${clipId}:${transition.type}` : undefined),
    setEdgeTransition: (edge, transition) => commit((p) => ({ ...p, [edge]: transition && { ...transition } }), transition ? `edge:${edge}:${transition.type}` : undefined),
    transitionEdge: null,
    setTransitionEdge: (transitionEdge) => set({ transitionEdge }),
    setClipsMuted: (ids, muted) => commit((p) => {
      if (!p.clips.some((clip) => ids.includes(clip.id) && !!clip.muted !== muted)) return p;
      return { ...p, clips: p.clips.map((clip) => (ids.includes(clip.id) ? { ...clip, muted } : clip)) };
    }),
    setTransitionAll: (transition) => commit((p) => ({
      ...p, clips: p.clips.map((clip, index) => (index === 0 ? clip : { ...clip, transitionIn: transition && { ...transition } })),
    })),

    addEffect: (clipId, type) => mapEffects(clipId, (effects) => [...effects, makeEffect(type, {}, newId('fx'))]),
    setEffectParam: (clipId, effectId, key, value) => mapEffects(clipId, (effects) =>
      effects.map((effect) => (effect.id === effectId ? { ...effect, params: { ...effect.params, [key]: value } } : effect)),
    `fx:${effectId}:${key}`),
    toggleEffect: (clipId, effectId) => mapEffects(clipId, (effects) =>
      effects.map((effect) => (effect.id === effectId ? { ...effect, enabled: !effect.enabled } : effect)),
    ),
    removeEffect: (clipId, effectId) => mapEffects(clipId, (effects) => effects.filter((effect) => effect.id !== effectId)),
    moveEffect: (clipId, effectId, toIndex) => mapEffects(clipId, (effects) => {
      const next = [...effects];
      const from = next.findIndex((effect) => effect.id === effectId);
      if (from < 0) return effects;
      const [effect] = next.splice(from, 1);
      next.splice(Math.max(0, Math.min(next.length, toIndex)), 0, effect);
      return next;
    }),
    resetEffect: (clipId, effectId) => mapEffects(clipId, (effects) =>
      effects.map((effect) => {
        const def = getEffect(effect.type);
        return effect.id === effectId && def ? { ...effect, params: defaultParams(def.params) } : effect;
      }),
    ),
    applyEffectsToAll: (clipId) => commit((p) => {
      const source = p.clips.find((clip) => clip.id === clipId);
      if (!source) return p;
      return {
        ...p,
        clips: p.clips.map((clip) => (clip.id === clipId ? clip : {
          ...clip, effects: source.effects.map((effect) => ({ ...effect, id: newId('fx'), params: { ...effect.params } })),
        })),
      };
    }),

    setLyrics: (lyrics) => commit((p) => ({ ...p, lyrics: lyrics && { ...lyrics, lines: sortLines(lyrics.lines) } })),
    updateLyricLine: (id, patch) => commit((p) => {
      if (!p.lyrics) return p;
      const lines = p.lyrics.lines.map((line) => (line.id === id ? normalizeLine({ ...line, ...patch, chars: patch.text !== undefined ? undefined : line.chars }) : line));
      return { ...p, lyrics: { ...p.lyrics, lines: sortLines(lines) } };
    }, `lyric:${id}:${Object.keys(patch).join()}`),
    removeLyricLine: (id) => commit((p) => (p.lyrics ? { ...p, lyrics: { ...p.lyrics, lines: p.lyrics.lines.filter((line) => line.id !== id) } } : p)),
    insertLyricLine: (afterId) => commit((p) => {
      const lines = p.lyrics?.lines ?? [];
      const nextId = lines.reduce((max, line) => Math.max(max, line.id), -1) + 1;
      const after = lines.find((line) => line.id === afterId) ?? lines[lines.length - 1];
      const start = after ? after.endTime : 0;
      const line: LyricLine = { id: nextId, startTime: start, endTime: start + 3, text: '' };
      return { ...p, lyrics: { ...(p.lyrics ?? {}), lines: sortLines([...lines, line]) } };
    }),
    setLyricStyle: (lyricStyle, mergeKey) => commit((p) => ({ ...p, lyricStyle }), mergeKey ?? 'lyricStyle'),
    addFonts: (fonts) => commit((p) => {
      const known = new Set(p.fonts.map((f) => f.family.toLowerCase()));
      const added = fonts.filter((f) => !known.has(f.family.toLowerCase()));
      return added.length ? { ...p, fonts: [...p.fonts, ...added] } : p;
    }),

    setAudio: (assetId) => commit((p) => ({ ...p, audio: assetId ? { assetId, offset: 0, volume: 1 } : null })),
    setAudioVolume: (volume) => commit((p) => (p.audio ? { ...p, audio: { ...p.audio, volume } } : p)),
    setAudioBalance: (balance) => commit((p) => ({ ...p, audioBalance: Math.max(-1, Math.min(1, balance)) }), 'audioBalance'),
  };
});

/** A deep copy of a clip with fresh ids (its own and its effects'). */
export function cloneClip(clip: VideoClip): VideoClip {
  return {
    ...clip,
    id: newId('clip'),
    transform: { ...clip.transform },
    effects: clip.effects.map((effect) => ({ ...effect, id: newId('fx'), params: { ...effect.params } })),
    transitionIn: clip.transitionIn && { ...clip.transitionIn },
  };
}

function normalizeLine(line: LyricLine): LyricLine {
  const startTime = Math.max(0, line.startTime);
  return { ...line, startTime, endTime: Math.max(startTime + 0.1, line.endTime) };
}

function sortLines(lines: LyricLine[]): LyricLine[] {
  return [...lines].sort((a, b) => a.startTime - b.startTime || a.id - b.id);
}

export const selectDirty = (state: EditorState) => state.project !== state.savedProject;

export const selectSelectedClip = (state: EditorState) =>
  state.project.clips.find((clip) => clip.id === state.selectedClipId) ?? null;
