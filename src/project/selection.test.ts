import { beforeEach, describe, expect, it } from 'vitest';
import { emptyProject, useEditor } from './store';
import type { MediaAsset } from './types';

const image: MediaAsset = { id: 'img', name: 'p.jpg', kind: 'image', url: '', width: 100, height: 100, duration: 0 };
const S = () => useEditor.getState();
let ids: string[] = [];
const order = () => S().project.clips.map((c) => ids.indexOf(c.id));

describe('selecting several clips', () => {
  beforeEach(() => {
    useEditor.setState({ project: emptyProject(), past: [], future: [], selectedClipId: null, selectedClipIds: [] });
    S().addAssets([image]);
    for (let i = 0; i < 5; i++) S().addToTimeline('img');
    ids = S().project.clips.map((c) => c.id);
  });

  it('toggles with Ctrl and extends a range with Shift from the last-clicked clip', () => {
    S().selectClip(ids[1]);
    S().toggleClipSelection(ids[3]);
    expect(S().selectedClipIds).toEqual([ids[1], ids[3]]);
    expect(S().selectedClipId).toBe(ids[3]);
    S().toggleClipSelection(ids[3]);
    expect(S().selectedClipIds).toEqual([ids[1]]);
    S().selectClipRange(ids[4]);
    expect(S().selectedClipIds).toEqual(ids.slice(1, 5));
    expect(S().selectedClipId).toBe(ids[1]);
    S().selectClipRange(ids[0]);
    expect(S().selectedClipIds).toEqual(ids.slice(0, 2));
  });

  it('deletes several clips in one undo step', () => {
    S().setSelection([ids[0], ids[2], ids[4]]);
    S().removeClips(S().selectedClipIds);
    expect(order()).toEqual([1, 3]);
    expect(S().selectedClipIds).toEqual([]);
    S().undo();
    expect(order()).toEqual([0, 1, 2, 3, 4]);
  });

  it('moves several clips together, in order', () => {
    S().moveClips([ids[0], ids[2]], 4); // before the clip now at index 4
    expect(order()).toEqual([1, 3, 0, 2, 4]);
    S().undo();
    S().moveClips([ids[3], ids[1]], 0);
    expect(order()).toEqual([1, 3, 0, 2, 4]);
    S().undo();
    S().moveClips([ids[1], ids[3]], 5);
    expect(order()).toEqual([0, 2, 4, 1, 3]);
    const pastLength = S().past.length;
    S().moveClips([ids[1], ids[3]], 3); // a drop onto their own spot changes nothing
    expect(order()).toEqual([0, 2, 4, 1, 3]);
    expect(S().past.length).toBe(pastLength);
  });

  it('forgets clips an undo removes', () => {
    S().duplicateClips([ids[0]]);
    expect(S().selectedClipIds).toHaveLength(1);
    S().undo();
    expect(S().selectedClipIds).toEqual([]);
    expect(S().selectedClipId).toBeNull();
  });
});
