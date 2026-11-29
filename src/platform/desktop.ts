/** The desktop bridge exposed by electron/preload.cjs. Absent when the UI runs in a plain browser. */
export interface EncoderInfo { id: string; label: string; kind: 'cpu' | 'gpu' }
export interface ProbeResult { ffmpeg: string | null; version: string | null; encoders: EncoderInfo[] }
export type ExportQuality = 'best' | 'high' | 'small';
export interface ExportStartOptions {
  outputPath: string;
  width: number;
  height: number;
  fps: number;
  duration: number;
  encoder: string;
  quality: ExportQuality;
  audioWav?: ArrayBuffer;
  /** Raw frame layout the page sends: packed planar YUV from the GPU. */
  pixelFormat: 'yuv420p' | 'yuv420p10le';
}

interface DesktopBridge {
  desktop: true;
  platform: string;
  selfTest: string | null;
  pathForFile(file: File): string | null;
  fileExists(path: string): Promise<boolean>;
  export: {
    probe(): Promise<ProbeResult>;
    choose(defaultName: string): Promise<string | null>;
    start(options: ExportStartOptions): Promise<boolean>;
    frame(bytes: Uint8Array): Promise<void>;
    finish(): Promise<{ outputPath: string; size: number }>;
    cancel(): Promise<void>;
    /** MP4 copy (stream copy, no re-encode) of a clip in another container, for WebCodecs decoding. */
    remux(path: string): Promise<string | null>;
    /** A clip's sound as a temporary stereo float WAV at `sampleRate`; null when it has none. */
    extractAudio(path: string, sampleRate: number): Promise<string | null>;
  };
  project: {
    save(args: { json: string; filePath?: string | null; name: string }): Promise<string | null>;
    open(): Promise<{ filePath: string; json: string } | null>;
  };
  reveal(path: string): Promise<void>;
  openPath(path: string): Promise<string>;
  quit(): Promise<void>;
}

export const desktop: DesktopBridge | null = (globalThis as unknown as { remixwell?: DesktopBridge }).remixwell ?? null;

/** URL the renderer can load a local file from (streamed by the main process, with seeking). */
export const mediaUrl = (filePath: string) => `media://local/${encodeURIComponent(filePath)}`;
