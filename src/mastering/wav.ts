import { clamp } from '../utils/math';

interface EncodeWavOptions {
  bitDepth?: 16 | 24;
  sampleRate?: number;
  onProgress?: (progress: number) => void;
}

const HEADER_BYTES = 44;
/** Frames converted between yields to the event loop (about 10 ms of work per slice on a typical machine). */
const FRAMES_PER_SLICE = 1 << 18;

async function resampleBuffer(audioBuffer: AudioBuffer, sampleRate: number): Promise<AudioBuffer> {
  if (audioBuffer.sampleRate === sampleRate) return audioBuffer;
  const length = Math.ceil(audioBuffer.duration * sampleRate);
  const context = new OfflineAudioContext(audioBuffer.numberOfChannels, length, sampleRate);
  const source = context.createBufferSource();
  source.buffer = audioBuffer;
  source.connect(context.destination);
  source.start(0);
  return context.startRendering();
}

function writeHeader(view: DataView, channels: number, sampleRate: number, bitDepth: number, dataSize: number) {
  const ascii = (offset: number, text: string) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
  const bytesPerSample = bitDepth / 8;
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * bytesPerSample, true);
  view.setUint16(32, channels * bytesPerSample, true);
  view.setUint16(34, bitDepth, true);
  ascii(36, 'data');
  view.setUint32(40, dataSize, true);
}

/** Encodes an AudioBuffer as interleaved little-endian PCM WAV (24-bit / 48 kHz by default). */
export async function encodeWav(audioBuffer: AudioBuffer, options: EncodeWavOptions = {}): Promise<ArrayBuffer> {
  const sampleRate = options.sampleRate ?? 48000;
  const bitDepth = options.bitDepth ?? 24;
  const source = await resampleBuffer(audioBuffer, sampleRate);
  const channelCount = source.numberOfChannels;
  const frameCount = source.length;
  const bytesPerSample = bitDepth / 8;
  const dataSize = frameCount * channelCount * bytesPerSample;

  const output = new ArrayBuffer(HEADER_BYTES + dataSize);
  writeHeader(new DataView(output), channelCount, sampleRate, bitDepth, dataSize);

  const channels = Array.from({ length: channelCount }, (_, index) => source.getChannelData(index));
  const scale = bitDepth === 16 ? 32767 : 8388607;
  const min = -scale - 1;
  const bytes = new Uint8Array(output);
  let offset = HEADER_BYTES;

  for (let start = 0; start < frameCount; start += FRAMES_PER_SLICE) {
    const end = Math.min(frameCount, start + FRAMES_PER_SLICE);
    for (let frame = start; frame < end; frame++) {
      for (let channel = 0; channel < channelCount; channel++) {
        const value = clamp(Math.round(clamp(channels[channel][frame], -1, 1) * scale), min, scale);
        bytes[offset++] = value & 0xff;
        bytes[offset++] = (value >> 8) & 0xff;
        if (bitDepth === 24) bytes[offset++] = (value >> 16) & 0xff;
      }
    }
    options.onProgress?.(end / frameCount);
    if (end < frameCount) await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }

  return output;
}

export async function encodeWavBlob(audioBuffer: AudioBuffer, options: EncodeWavOptions = {}): Promise<Blob> {
  return new Blob([await encodeWav(audioBuffer, options)], { type: 'audio/wav' });
}
