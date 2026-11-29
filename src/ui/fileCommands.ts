import { openProject, saveProject } from '../project/file';
import { selectDirty, useEditor } from '../project/store';
import { player } from '../player/player';
import { toast } from './toast';

const confirmDiscard = () => !selectDirty(useEditor.getState()) || window.confirm('Discard unsaved changes to this project?');

export async function cmdSave(as = false) {
  try {
    const path = await saveProject(as);
    if (path) toast(`Saved ${path.split(/[\/]/).pop()}`);
  } catch (error) { toast(`Couldn't save: ${(error as Error).message}`); }
}

export async function cmdOpen() {
  if (!confirmDiscard()) return;
  try {
    player.pause();
    const missing = await openProject();
    if (missing === null) return;
    player.seek(0);
    if (missing.length) useEditor.getState().setPanel('media');
    toast(missing.length ? `Opened. Missing files: ${missing.join(', ')}. Use Locate… in Media to find them.` : 'Project opened', missing.length ? 8000 : 3000);
  } catch (error) { toast(`Couldn't open: ${(error as Error).message}`); }
}

export function cmdNew() {
  if (!confirmDiscard()) return;
  player.pause();
  useEditor.getState().newProject();
  player.seek(0);
}
