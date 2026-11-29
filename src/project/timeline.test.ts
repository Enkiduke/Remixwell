import { beforeEach, describe, expect, it } from 'vitest';
import { layersAt, placeClips, projectDuration } from './timeline';
import { emptyProject, useEditor } from './store';
import { DEFAULT_TRANSFORM, type MediaAsset, type VideoClip } from './types';

const clip = (id: string, duration: number, transitionIn?: VideoClip['transitionIn']): VideoClip => ({
  id, assetId: 'a', duration, inPoint: 0, transform: DEFAULT_TRANSFORM, effects: [], transitionIn,
});

describe('timeline layout', () => {
  it('places clips back to back', () => {
    const placed = placeClips([clip('a', 2), clip('b', 3)]);
    expect(placed.map((p) => [p.start, p.end])).toEqual([[0, 2], [2, 5]]);
  });

  it('centres a transition on the cut and reports progress', () => {
    const placed = placeClips([clip('a', 4), clip('b', 4, { type: 'crossfade', duration: 1 })]);
    expect(layersAt(placed, 3.4).kind).toBe('single');
    const mid = layersAt(placed, 4);
    expect(mid.kind).toBe('transition');
    if (mid.kind === 'transition') {
      expect(mid.progress).toBeCloseTo(0.5);
      expect(mid.fromTime).toBeCloseTo(4);
      expect(mid.toTime).toBeCloseTo(0);
    }
    expect(layersAt(placed, 4.6).kind).toBe('single');
    expect(layersAt(placed, 8).kind).toBe('empty');
  });

  it('caps a transition at the shorter clip', () => {
    const placed = placeClips([clip('a', 0.5), clip('b', 4, { type: 'crossfade', duration: 3 })]);
    const at = layersAt(placed, 0.7);
    expect(at.kind).toBe('transition');
  });
});

describe('editor store', () => {
  const image: MediaAsset = { id: 'img', name: 'p.jpg', kind: 'image', url: '', width: 100, height: 100, duration: 0 };
  const video: MediaAsset = { id: 'vid', name: 'v.mp4', kind: 'video', url: '', width: 100, height: 100, duration: 10 };
  const song: MediaAsset = { id: 'song', name: 's.wav', kind: 'audio', url: '', width: 0, height: 0, duration: 200 };

  beforeEach(() => useEditor.setState({ project: emptyProject(), past: [], future: [], selectedClipId: null, selectedClipIds: [] }));

  it('adds, splits, trims and undoes', () => {
    const s = useEditor.getState();
    s.addAssets([image, video, song]);
    s.addToTimeline('img');
    s.addToTimeline('vid');
    s.addToTimeline('song');
    let p = useEditor.getState().project;
    expect(p.clips.map((c) => c.duration)).toEqual([5, 10]);
    expect(p.audio?.assetId).toBe('song');
    expect(projectDuration(p)).toBe(200);

    useEditor.getState().splitClip(p.clips[1].id, 4);
    p = useEditor.getState().project;
    expect(p.clips.map((c) => [c.duration, c.inPoint])).toEqual([[5, 0], [4, 0], [6, 4]]);

    // Video can't grow past its source; trimming the start moves the in-point.
    useEditor.getState().setClipDuration(p.clips[2].id, 99);
    expect(useEditor.getState().project.clips[2].duration).toBe(6);
    useEditor.getState().trimClipStart(p.clips[2].id, 1);
    expect(useEditor.getState().project.clips[2]).toMatchObject({ duration: 5, inPoint: 5 });

    useEditor.getState().undo();
    useEditor.getState().undo();
    expect(useEditor.getState().project.clips[2]).toMatchObject({ duration: 6, inPoint: 4 });
  });

  it('starts a new undo step for an edit right after an undo', () => {
    const s = useEditor.getState();
    s.addAssets([image]);
    s.addToTimeline('img');
    const id = useEditor.getState().project.clips[0].id;
    useEditor.getState().setClipDuration(id, 3);
    useEditor.getState().undo();
    useEditor.getState().setClipDuration(id, 4); // same merge key, well within a second
    expect(useEditor.getState().project.clips[0].duration).toBe(4);
    useEditor.getState().undo();
    expect(useEditor.getState().project.clips[0].duration).toBe(5);
  });

  it('reorders clips', () => {
    const s = useEditor.getState();
    s.addAssets([image, video]);
    s.addToTimeline('img');
    s.addToTimeline('vid');
    const [first] = useEditor.getState().project.clips;
    useEditor.getState().moveClip(first.id, 2);
    expect(useEditor.getState().project.clips.map((c) => c.assetId)).toEqual(['vid', 'img']);
  });

  it('keeps lyric lines sorted and valid', () => {
    const s = useEditor.getState();
    s.setLyrics({ lines: [{ id: 0, startTime: 5, endTime: 8, text: 'b' }, { id: 1, startTime: 1, endTime: 4, text: 'a' }] });
    expect(useEditor.getState().project.lyrics!.lines.map((l) => l.text)).toEqual(['a', 'b']);
    useEditor.getState().updateLyricLine(1, { startTime: 9, endTime: 2 });
    const lines = useEditor.getState().project.lyrics!.lines;
    expect(lines.map((l) => l.text)).toEqual(['b', 'a']);
    expect(lines[1].endTime).toBeGreaterThan(lines[1].startTime);
    expect(projectDuration(useEditor.getState().project)).toBeCloseTo(9.1);
    useEditor.getState().insertLyricLine(0);
    expect(useEditor.getState().project.lyrics!.lines).toHaveLength(3);
  });
});
