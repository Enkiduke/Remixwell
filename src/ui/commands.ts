import { player } from '../player/player';
import { useEditor } from '../project/store';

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
