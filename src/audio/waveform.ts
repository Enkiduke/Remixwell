/** Peak level per bin across all channels, for drawing a waveform. Cached per buffer (original and master). */
const cache = new WeakMap<AudioBuffer, Float32Array>();

export function waveformPeaks(buffer: AudioBuffer, bins = 4000): Float32Array {
  const cached = cache.get(buffer);
  if (cached && cached.length === bins) return cached;
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const length = channels[0]?.length ?? 0;
  const out = new Float32Array(bins);
  const per = Math.max(1, Math.floor(length / bins));
  for (let b = 0; b < bins; b++) {
    let max = 0;
    for (let i = b * per, end = Math.min(length, i + per); i < end; i += 4) {
      for (const data of channels) { const v = Math.abs(data[i]); if (v > max) max = v; }
    }
    out[b] = max;
  }
  cache.set(buffer, out);
  return out;
}
