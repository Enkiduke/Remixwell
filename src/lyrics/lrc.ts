import type { LyricsData, CharTiming } from '../types';

/**
 * Parse LRC lyrics.
 * Supports standard LRC and per-character LRC: [mm:ss.xx]<mm:ss.xx>a...
 */
export function parseLRC(lrcText: string): LyricsData {
  const lines = lrcText.split('\n').map(l => l.trim()).filter(Boolean);
  const result: LyricsData = { lines: [] };
  const metaRegex = /^\[([a-z]+):(.+)\]$/;
  const timeRegex = /\[(\d{2}):(\d{2})\.(\d{2,3})\]/g;

  const parsedLines: { time: number; text: string; chars?: CharTiming[] }[] = [];
  const sectionStarts: Array<{ label: string; time: number }> = [];
  let pendingSection: string | null = null;

  for (const line of lines) {
    const sectionMatch = line.match(/^\[(intro|verse(?:\s+\d+)?|pre[- ]?chorus|chorus(?:\s+\d+)?|bridge|breakdown|outro)\]$/i);
    if (sectionMatch) {
      pendingSection = sectionMatch[1].replace(/\b\w/g, (character) => character.toUpperCase());
      continue;
    }
    const metaMatch = line.match(metaRegex);
    if (metaMatch) {
      const [, key, value] = metaMatch;
      if (key === 'ti') result.title = value.trim();
      if (key === 'ar') result.artist = value.trim();
      continue;
    }

    const times: number[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    timeRegex.lastIndex = 0;

    while ((match = timeRegex.exec(line)) !== null) {
      const minutes = parseInt(match[1], 10);
      const seconds = parseInt(match[2], 10);
      const ms = match[3].length === 2 ? parseInt(match[3], 10) * 10 : parseInt(match[3], 10);
      times.push(minutes * 60 + seconds + ms / 1000);
      lastIndex = timeRegex.lastIndex;
    }

    if (times.length === 0) continue;

    const text = line.slice(lastIndex).trim();
    const charRegex = /<(\d{2}):(\d{2})\.(\d{2,3})>(.)/g;
    const chars: CharTiming[] = [];
    let charMatch: RegExpExecArray | null;

    while ((charMatch = charRegex.exec(text)) !== null) {
      const m = parseInt(charMatch[1], 10);
      const s = parseInt(charMatch[2], 10);
      const ms = charMatch[3].length === 2 ? parseInt(charMatch[3], 10) * 10 : parseInt(charMatch[3], 10);
      chars.push({
        char: charMatch[4],
        startTime: m * 60 + s + ms / 1000,
        endTime: 0,
      });
    }

    for (let i = 0; i < chars.length - 1; i++) chars[i].endTime = chars[i + 1].startTime;
    if (chars.length > 0) chars[chars.length - 1].endTime = chars[chars.length - 1].startTime + 0.3;

    const cleanText = chars.length > 0 ? chars.map(c => c.char).join('') : text;
    if (pendingSection && times.length > 0) {
      sectionStarts.push({ label: pendingSection, time: Math.min(...times) });
      pendingSection = null;
    }
    for (const time of times) {
      parsedLines.push({ time, text: cleanText, chars: chars.length > 0 ? chars.map(c => ({ ...c })) : undefined });
    }
  }

  parsedLines.sort((a, b) => a.time - b.time);

  result.lines = parsedLines.map((item, index) => ({
    id: index,
    startTime: item.time,
    endTime: index < parsedLines.length - 1 ? parsedLines[index + 1].time : item.time + 5,
    text: item.text,
    ...(item.chars ? { chars: item.chars } : {}),
  }));

  if (sectionStarts.length > 0) {
    sectionStarts.sort((a, b) => a.time - b.time);
    const songEnd = result.lines.at(-1)?.endTime ?? sectionStarts.at(-1)?.time ?? 0;
    result.sections = sectionStarts.map((section, index) => ({
      id: `lrc-section-${index}`,
      label: section.label,
      startTime: section.time,
      endTime: sectionStarts[index + 1]?.time ?? songEnd,
      source: 'lrc',
      confidence: 1,
    }));
  }

  return result;
}

/**
 * Generate evenly timed lyrics from plain text.
 */
export function parsePlainText(text: string, duration: number): LyricsData {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const interval = duration / lines.length;

  return {
    lines: lines.map((text, index) => ({
      id: index,
      startTime: index * interval,
      endTime: (index + 1) * interval,
      text,
    })),
  };
}

/**
 * Export lyrics as LRC text.
 */
export function exportLRC(data: LyricsData): string {
  let result = '';
  if (data.title) result += `[ti:${data.title}]\n`;
  if (data.artist) result += `[ar:${data.artist}]\n`;

  let sectionIndex = 0;
  for (const line of data.lines) {
    while (data.sections?.[sectionIndex] && data.sections[sectionIndex].startTime <= line.startTime + 0.01) {
      result += `[${data.sections[sectionIndex].label}]\n`;
      sectionIndex++;
    }
    const min = Math.floor(line.startTime / 60);
    const sec = Math.floor(line.startTime % 60);
    const ms = Math.floor((line.startTime % 1) * 100);
    result += `[${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(ms).padStart(2, '0')}]${line.text}\n`;
  }

  return result;
}
