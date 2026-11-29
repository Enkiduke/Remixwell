import { desktop, mediaUrl } from '../platform/desktop';
import { newId } from './store';
import type { MediaAsset, MediaKind } from './types';

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;
const VIDEO_EXT = /\.(mp4|m4v|mov|webm|mkv)$/i;
const AUDIO_EXT = /\.(wav|mp3|flac|ogg|m4a|aac|opus)$/i;

export function kindOf(file: File): MediaKind | null {
  if (file.type.startsWith('image/') || IMAGE_EXT.test(file.name)) return 'image';
  if (file.type.startsWith('video/') || VIDEO_EXT.test(file.name)) return 'video';
  if (file.type.startsWith('audio/') || AUDIO_EXT.test(file.name)) return 'audio';
  return null;
}

export const ACCEPT = 'image/*,video/*,audio/*,.mkv,.flac';

/** The original File behind each asset, kept outside the (serialisable) project. */
export const assetFiles = new Map<string, File>();

function thumbnailOf(source: CanvasImageSource, width: number, height: number): string {
  const h = 90;
  const w = Math.max(1, Math.round((width / Math.max(1, height)) * h));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(source, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.75);
}

function probeImage(url: string): Promise<{ width: number; height: number; thumbnail: string }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight, thumbnail: thumbnailOf(img, img.naturalWidth, img.naturalHeight) });
    img.onerror = () => reject(new Error('Could not read image'));
    img.src = url;
  });
}

function probeVideo(url: string): Promise<{ width: number; height: number; duration: number; thumbnail: string }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.preload = 'auto';
    let probingLength = false;
    video.onloadedmetadata = () => {
      // Some WebM files (e.g. browser recordings) don't store their length; seeking to the end makes the browser find it.
      if (!Number.isFinite(video.duration)) { probingLength = true; video.currentTime = 1e9; return; }
      video.currentTime = Math.min(0.5, video.duration / 2);
    };
    video.onseeked = () => {
      if (probingLength) { probingLength = false; video.currentTime = Math.min(0.5, video.duration / 2); return; }
      resolve({
        width: video.videoWidth, height: video.videoHeight, duration: video.duration,
        thumbnail: thumbnailOf(video, video.videoWidth, video.videoHeight),
      });
    };
    video.onerror = () => reject(new Error('Could not read video (unsupported codec?)'));
    video.src = url;
  });
}

function probeAudio(url: string): Promise<{ duration: number }> {
  return new Promise((resolve, reject) => {
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => resolve({ duration: audio.duration });
    audio.onerror = () => reject(new Error('Could not read audio'));
    audio.src = url;
  });
}

/** Size, length and thumbnail of a file at `url` (re-read when a missing file is relinked). */
export async function probeAsset(kind: MediaKind, url: string): Promise<Partial<MediaAsset>> {
  if (kind === 'image') return { ...(await probeImage(url)), duration: 0 };
  if (kind === 'video') return probeVideo(url);
  return probeAudio(url);
}

/** Turns dropped or picked files into assets. Unsupported files are reported, not thrown. */
/** `paths` names the file on disk for Files that didn't come from a picker or a drop (e.g. ones read by path). */
export async function importFiles(files: File[], paths?: Map<File, string>): Promise<{ assets: MediaAsset[]; errors: string[] }> {
  const assets: MediaAsset[] = [];
  const errors: string[] = [];
  for (const file of files) {
    const kind = kindOf(file);
    if (!kind) { errors.push(`${file.name}: not an image, video or audio file`); continue; }
    // In the desktop app the file is streamed from disk by path (and survives save/reopen); in a browser, an object URL.
    const path = paths?.get(file) ?? desktop?.pathForFile(file) ?? undefined;
    const url = path ? mediaUrl(path) : URL.createObjectURL(file);
    try {
      const id = newId(kind);
      if (kind === 'image') {
        const info = await probeImage(url);
        assets.push({ id, name: file.name, kind, url, path, duration: 0, ...info });
      } else if (kind === 'video') {
        const info = await probeVideo(url);
        assets.push({ id, name: file.name, kind, url, path, ...info });
      } else {
        const info = await probeAudio(url);
        assets.push({ id, name: file.name, kind, url, path, width: 0, height: 0, ...info });
      }
      assetFiles.set(id, file);
    } catch (error) {
      if (!path) URL.revokeObjectURL(url);
      errors.push(`${file.name}: ${(error as Error).message}`);
    }
  }
  return { assets, errors };
}
