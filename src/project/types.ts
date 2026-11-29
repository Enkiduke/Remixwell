import type { EffectInstance } from '../effects/types';
import type { ImportedGoogleFont } from '../fonts/googleFonts';
import type { LyricsData, LyricStyle } from '../types';

export type MediaKind = 'image' | 'video' | 'audio';

/** A file the user imported. `url` is playable in the renderer (an object URL for now). */
export interface MediaAsset {
  id: string;
  name: string;
  kind: MediaKind;
  url: string;
  /** Absolute path on disk (desktop app), so saved projects can find the file again. */
  path?: string;
  /** The file couldn't be found when the project was opened. */
  missing?: boolean;
  /** Pixel size for images and video. */
  width: number;
  height: number;
  /** Seconds, for video and audio. Images have no intrinsic length. */
  duration: number;
  /** Small JPEG data URL for the media bin and timeline. */
  thumbnail?: string;
}

export type FitMode = 'cover' | 'contain';
export type MotionPreset = 'none' | 'zoomIn' | 'zoomOut' | 'panLeft' | 'panRight' | 'panUp' | 'panDown';

/** How the picture sits in the frame, plus optional slow camera motion across the clip (Ken Burns). */
export interface ClipTransform {
  fit: FitMode;
  /** 1 = fitted; above 1 zooms in. */
  scale: number;
  /** 0..1, where the crop sits when the picture is larger than the frame. */
  offsetX: number;
  offsetY: number;
  motion: MotionPreset;
  /** 0..1 strength of the motion preset. */
  motionAmount: number;
}

export type TransitionType =
  | 'crossfade' | 'dipBlack' | 'dipWhite' | 'blurDissolve' | 'zoom' | 'wipeLeft' | 'wipeRight' | 'wipeUp' | 'wipeDown'
  | 'slideLeft' | 'slideRight' | 'circle' | 'lightLeak' | 'glitch';

/** Transition from the previous clip into this one, centred on the cut. */
export interface Transition {
  type: TransitionType;
  /** Seconds. */
  duration: number;
}

export interface VideoClip {
  id: string;
  assetId: string;
  /** Length on the timeline, seconds. */
  duration: number;
  /** Where in the source video the clip starts (seconds). Ignored for images. */
  inPoint: number;
  transform: ClipTransform;
  effects: EffectInstance[];
  /** Transition into this clip from the one before it. Ignored on the first clip. */
  transitionIn?: Transition;
  /** Video clips: level of the clip's own sound, 0..2 (1 = as recorded). Absent means 1. */
  volume?: number;
  /** Video clips: the clip's own sound is off. */
  muted?: boolean;
}

export interface AudioTrack {
  assetId: string;
  /** Seconds the song is offset on the timeline (usually 0). */
  offset: number;
  volume: number;
}

export interface ProjectSettings {
  width: number;
  height: number;
  fps: number;
}

export interface Project {
  version: 1;
  name: string;
  settings: ProjectSettings;
  assets: MediaAsset[];
  /** The main video track. Clips play back to back in order (a "magnetic" track, like Clipchamp's). */
  clips: VideoClip[];
  /** Project-wide effects layer applied seamlessly across all clips and transitions. */
  effects: EffectInstance[];
  audio: AudioTrack | null;
  /** Timed lyrics, drawn over the video. */
  lyrics: LyricsData | null;
  lyricStyle: LyricStyle;
  /** Fonts the user added beyond the built-in list. */
  fonts: ImportedGoogleFont[];
  /** Song vs clip audio: -1 song only, 0 both at full level, 1 clip audio only (see audio/clipAudio.ts). */
  audioBalance: number;
  /** Transition from black into the first clip, at the very start of the video. */
  intro?: Transition;
  /** Transition from the last clip to black, at the very end of the video. */
  outro?: Transition;
}

/** A clip with its resolved position on the timeline. */
export interface PlacedClip {
  clip: VideoClip;
  index: number;
  start: number;
  end: number;
}

export const DEFAULT_TRANSFORM: ClipTransform = {
  fit: 'cover', scale: 1, offsetX: 0.5, offsetY: 0.5, motion: 'none', motionAmount: 0.5,
};

export const DEFAULT_IMAGE_DURATION = 5;
export const DEFAULT_TRANSITION_DURATION = 1;
export const MIN_CLIP_DURATION = 0.25;
