export function colorInputValue(color?: string, fallback = '#ffffff') {
  if (!color) return fallback;
  if (/^#[0-9a-f]{6}$/i.test(color)) return color;
  if (/^#[0-9a-f]{3}$/i.test(color)) {
    return `#${color.slice(1).split('').map((ch) => ch + ch).join('')}`;
  }

  const match = color.match(/rgba?\(([^)]+)\)/i);
  if (!match) return fallback;

  const [r, g, b] = match[1].split(',').map((part) => Number.parseFloat(part.trim()));
  if (![r, g, b].every(Number.isFinite)) return fallback;

  return `#${[r, g, b]
    .map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0'))
    .join('')}`;
}
