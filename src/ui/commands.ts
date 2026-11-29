import { player } from '../player/player';
import { useEditor } from '../project/store';
import { pasteIndex, placeClips } from '../project/timeline';
import type { VideoClip } from '../project/types';

/** Splits whichever clip is under the playhead. */
export function splitAtPlayhead() {
  const { project, splitClip } = useEditor.getState();
  const time = player.time();
  let start = 0;
  for (const clip of project.clips) {
    if (time > start && time < start + clip.duration) { splitClip(clip.id, time - start); return; }
    start += clip.duration;
  }
}

/** Clips copied with Ctrl+C (kept as plain data; pasting makes fresh copies). */
let clipboard: VideoClip[] = [];

/** The clips to act on: the selection, in timeline order. */
export function selectedClips(): VideoClip[] {
  const { project, selectedClipIds } = useEditor.getState();
  return project.clips.filter((clip) => selectedClipIds.includes(clip.id));
}

export function copySelection(): number {
  const clips = selectedClips();
  if (clips.length) clipboard = clips.map((clip) => structuredClone(clip));
  return clips.length;
}

/** Pastes the copied clips at the playhead and moves the playhead to the start of the pasted clips. */
export function pasteAtPlayhead(): number {
  if (!clipboard.length) return 0;
  const { project, insertClipCopies } = useEditor.getState();
  const index = pasteIndex(project.clips, player.time(), project.settings.fps);
  const ids = insertClipCopies(clipboard, index);
  if (ids.length) player.seek(placeClips(useEditor.getState().project.clips)[index].start);
  return ids.length;
}

export function duplicateSelection(): number {
  return useEditor.getState().duplicateClips(selectedClips().map((clip) => clip.id)).length;
}

export function deleteSelection(): number {
  const ids = selectedClips().map((clip) => clip.id);
  if (ids.length) useEditor.getState().removeClips(ids);
  return ids.length;
}

/** M: turns the selected video clips' own sound off (or back on when they're all off already). */
export function toggleMuteSelection(): number {
  const { project, setClipsMuted } = useEditor.getState();
  const videos = selectedClips().filter((clip) => project.assets.find((a) => a.id === clip.assetId)?.kind === 'video');
  if (videos.length) setClipsMuted(videos.map((clip) => clip.id), !videos.every((clip) => clip.muted));
  return videos.length;
}
