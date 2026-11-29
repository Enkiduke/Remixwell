import { beforeEach, describe, expect, it } from 'vitest';
import { emptyProject, useEditor } from './store';
import { pasteIndex } from './timeline';
import { DEFAULT_TRANSFORM, type MediaAsset, type VideoClip } from './types';

const clip = (id: string, duration: number): VideoClip => ({ id, assetId: 'vid', duration, inPoint: 0, transform: DEFAULT_TRANSFORM, effects: [] });
const video: MediaAsset = { id: 'vid', name: 'v.mp4', kind: 'video', url: '', width: 100, height: 100, duration: 10 };

describe('paste position', () => {
  const clips = [clip('a', 2), clip('b', 3), clip('c', 4)];
  it('lands on a cut at the playhead', () => {
    expect(pasteIndex(clips, 0, 30)).toBe(0);
    expect(pasteIndex(clips, 2, 30)).toBe(1);
    expect(pasteIndex(clips, 5.01, 30)).toBe(2); // within half a frame
  });
  it('goes after the clip under the playhead', () => {
    expect(pasteIndex(clips, 0.5, 30)).toBe(1);
    expect(pasteIndex(clips, 3, 30)).toBe(2);
    expect(pasteIndex(clips, 8, 30)).toBe(3);
  });
  it('appends past the end', () => expect(pasteIndex(clips, 50, 30)).toBe(3));
});

describe('copying clips', () => {
  beforeEach(() => {
    useEditor.setState({ project: emptyProject(), past: [], future: [], selectedClipId: null, selectedClipIds: [] });
    const s = useEditor.getState();
    s.addAssets([video]);
    s.addToTimeline('vid');
    s.addToTimeline('vid');
    const [a, b] = useEditor.getState().project.clips;
    s.trimClipStart(a.id, 2);
    s.updateClip(b.id, { volume: 0.5, muted: true, transform: { ...DEFAULT_TRANSFORM, scale: 1.4, motion: 'zoomIn' }, transitionIn: { type: 'crossfade', duration: 0.8 } });
    s.addEffect(b.id, 'veil');
  });

  it('duplicates a clip right after itself with everything but its ids', () => {
    const before = useEditor.getState().project.clips;
    const pastLength = useEditor.getState().past.length;
    const [id] = useEditor.getState().duplicateClips([before[1].id]);
    const after = useEditor.getState().project.clips;
    expect(after).toHaveLength(3);
    const copy = after[2];
    expect(copy.id).toBe(id);
    expect(copy.id).not.toBe(before[1].id);
    const { id: _a, effects: fxA, ...restA } = copy;
    const { id: _b, effects: fxB, ...restB } = before[1];
    expect(restA).toEqual(restB);
    expect(fxA.map(({ id: _, ...e }) => e)).toEqual(fxB.map(({ id: _, ...e }) => e));
    expect(fxA[0].id).not.toBe(fxB[0].id);
    expect(fxA[0].params).not.toBe(fxB[0].params);
    expect(Object.keys(fxA[0].params).length).toBeGreaterThan(0);
    expect(useEditor.getState().selectedClipId).toBe(id);
    expect(useEditor.getState().past.length).toBe(pastLength + 1);
    useEditor.getState().undo();
    expect(useEditor.getState().project.clips).toEqual(before);
  });

  it('inserts copies at an index and keeps the trim', () => {
    const [a] = useEditor.getState().project.clips;
    useEditor.getState().insertClipCopies([a], 0);
    const clips = useEditor.getState().project.clips;
    expect(clips[0]).toMatchObject({ assetId: 'vid', duration: 8, inPoint: 2 });
    expect(clips[1].id).toBe(a.id);
  });

  it('skips clips whose media was removed', () => {
    const [a] = useEditor.getState().project.clips;
    expect(useEditor.getState().insertClipCopies([{ ...a, assetId: 'gone' }], 0)).toEqual([]);
    expect(useEditor.getState().project.clips).toHaveLength(2);
  });
});
