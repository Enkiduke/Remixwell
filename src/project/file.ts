import { normalizeStack } from '../effects/stack';
import { DEFAULT_LYRIC_STYLE } from '../lyrics/defaultStyle';
import { changeSettings, useMastering } from '../mastering/controller';
import { DEFAULT_MASTERING_SETTINGS } from '../mastering/presets';
import { desktop, mediaUrl } from '../platform/desktop';
import { assetFiles, probeAsset } from './media';
import { emptyProject, useEditor } from './store';
import { DEFAULT_TRANSFORM, type MediaAsset, type Project } from './types';

/** On-disk format. Media is referenced by absolute path, never embedded, so project files stay small. */
interface ProjectFile {
  app: 'remixwell';
  format: 1;
  savedAt: string;
  project: Omit<Project, 'assets'> & { assets: Array<Omit<MediaAsset, 'url'>> };
  mastering: unknown;
}

export function serializeProject(project: Project): string {
  const file: ProjectFile = {
    app: 'remixwell',
    format: 1,
    savedAt: new Date().toISOString(),
    project: { ...project, assets: project.assets.map(({ url: _url, missing: _missing, ...rest }) => rest) },
    mastering: useMastering.getState().settings,
  };
  return JSON.stringify(file, null, 1);
}

/** Validates and upgrades a parsed project file, filling anything absent with defaults. */
export function parseProjectFile(json: string): { project: Project; mastering: unknown } {
  let data: Partial<ProjectFile>;
  try { data = JSON.parse(json) as Partial<ProjectFile>; } catch { throw new Error('This file is not a Remixwell project.'); }
  if (data.app !== 'remixwell' || !data.project) throw new Error('This file is not a Remixwell project.');
  if ((data.format ?? 1) > 1) throw new Error('This project was saved by a newer version of Remixwell.');
  const base = emptyProject();
  const raw = data.project;
  const project: Project = {
    ...base,
    ...raw,
    settings: { ...base.settings, ...raw.settings },
    assets: (raw.assets ?? []).map((asset) => ({ ...asset, url: '' })),
    clips: (raw.clips ?? []).map((clip) => ({ ...clip, transform: { ...DEFAULT_TRANSFORM, ...clip.transform }, effects: normalizeStack(clip.effects) })),
    effects: normalizeStack(raw.effects),
    lyricStyle: { ...DEFAULT_LYRIC_STYLE, ...raw.lyricStyle },
    fonts: raw.fonts ?? [],
    lyrics: raw.lyrics ?? null,
    audio: raw.audio ?? null,
  };
  return { project, mastering: data.mastering };
}

/** Points an asset at its file on disk (the audio engine also needs the song as a File). */
async function linkAsset(asset: MediaAsset, path: string): Promise<MediaAsset> {
  const url = mediaUrl(path);
  if (asset.kind === 'audio') {
    const blob = await (await fetch(url)).blob();
    assetFiles.set(asset.id, new File([blob], asset.name, { type: blob.type }));
  }
  return { ...asset, path, url, missing: false };
}

/** Points each asset at its file again; files that moved or were deleted are flagged as missing. */
async function relink(project: Project): Promise<Project> {
  assetFiles.clear();
  const assets = await Promise.all(project.assets.map(async (asset) => {
    if (!asset.path || !desktop || !(await desktop.fileExists(asset.path))) return { ...asset, url: '', missing: true };
    return linkAsset(asset, asset.path);
  }));
  return { ...project, assets };
}

const folderOf = (path: string) => path.replace(/[\\/][^\\/]*$/, '');
const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/**
 * Relinks a missing asset to `path` (the file the user located), re-reading its size, length and thumbnail. Every
 * other missing asset whose file name is in the same folder is relinked too, so one "Locate…" fixes a moved folder.
 * Returns the names relinked.
 */
export async function relinkAsset(assetId: string, path: string): Promise<string[]> {
  const { project } = useEditor.getState();
  const target = project.assets.find((a) => a.id === assetId);
  if (!target || !desktop) return [];
  const folder = folderOf(path);
  const updates: MediaAsset[] = [];
  const relinkOne = async (asset: MediaAsset, file: string) => {
    const linked = await linkAsset(asset, file);
    const probed = await probeAsset(asset.kind, linked.url).catch(() => null);
    if (!probed) throw new Error(`${baseName(file)} could not be read as ${asset.kind === 'image' ? 'an image' : asset.kind}.`);
    updates.push({ ...linked, ...probed, name: baseName(file) });
  };
  await relinkOne(target, path);
  for (const asset of project.assets) {
    if (!asset.missing || asset.id === assetId) continue;
    const candidate = `${folder}\\${baseName(asset.path ?? asset.name)}`;
    if (await desktop.fileExists(candidate)) await relinkOne(asset, candidate).catch(() => undefined);
  }
  useEditor.getState().replaceAssets(updates);
  return updates.map((a) => a.name);
}

export async function openProjectFromJson(json: string, filePath: string | null) {
  const { project, mastering } = parseProjectFile(json);
  const linked = await relink(project);
  useEditor.getState().loadProject(linked, filePath);
  if (mastering && typeof mastering === 'object') changeSettings({ ...DEFAULT_MASTERING_SETTINGS, ...(mastering as object) });
  return linked.assets.filter((a) => a.missing).map((a) => a.name);
}

/** Save (or Save as… when `as` or the project was never saved). Returns the path, or null if cancelled. */
export async function saveProject(as = false): Promise<string | null> {
  const { project, projectPath, markSaved } = useEditor.getState();
  const json = serializeProject(project);
  if (desktop) {
    const path = await desktop.project.save({ json, filePath: as ? null : projectPath, name: project.name });
    if (path) markSaved(path);
    return path;
  }
  // Browser fallback: download the file (media can't be relinked without paths).
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  a.download = `${project.name || 'Untitled video'}.remixwell`;
  a.click();
  URL.revokeObjectURL(a.href);
  markSaved(null);
  return a.download;
}

export async function openProject(): Promise<string[] | null> {
  if (!desktop) throw new Error('Opening projects needs the Remixwell desktop app.');
  const result = await desktop.project.open();
  if (!result) return null;
  return openProjectFromJson(result.json, result.filePath);
}
