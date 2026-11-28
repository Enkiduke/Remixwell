import type { LyricLine, LyricsData, LyricStyle, LyricTheme } from '../types';
import { clamp, clamp01 } from '../utils/math';

interface ThemeConfig {
  name: string;
  currentFill: string;
  currentHighlight: string;
  currentGlow: string;
  currentGlowSize: number;
  currentStroke: string;
  currentStrokeWidth: number;
  currentShadow: string;
  currentShadowBlur: number;
  prevColor: string;
  prevAlpha: number;
  prevScale: number;
  nextColor: string;
  nextAlpha: number;
  nextScale: number;
  backdropColor: string;
  backdropBlur: number;
  breathAmplitude: number;
  breathSpeed: number;
  highlightLift: number;
}

const THEMES: Record<LyricTheme, ThemeConfig> = {
  dreamy: {
    name: 'Dream Glass', currentFill: 'rgba(200, 230, 255, 0.92)', currentHighlight: '#e0f0ff',
    currentGlow: 'rgba(120, 200, 255, 0.7)', currentGlowSize: 18, currentStroke: 'rgba(255, 255, 255, 0.15)',
    currentStrokeWidth: 0.8, currentShadow: 'rgba(80, 160, 255, 0.25)', currentShadowBlur: 12,
    prevColor: 'rgba(160, 200, 240, 0.25)', prevAlpha: 0.25, prevScale: 0.88,
    nextColor: 'rgba(160, 200, 240, 0.18)', nextAlpha: 0.18, nextScale: 0.92,
    backdropColor: 'rgba(0, 20, 50, 0.15)', backdropBlur: 20, breathAmplitude: 0.04, breathSpeed: 3.5, highlightLift: 4,
  },
  cream: {
    name: 'Cream Glow', currentFill: 'rgba(255, 248, 235, 0.95)', currentHighlight: '#fff5e0',
    currentGlow: 'rgba(255, 220, 150, 0.6)', currentGlowSize: 14, currentStroke: 'rgba(255, 240, 210, 0.2)',
    currentStrokeWidth: 0.6, currentShadow: 'rgba(200, 160, 80, 0.2)', currentShadowBlur: 10,
    prevColor: 'rgba(240, 225, 200, 0.22)', prevAlpha: 0.22, prevScale: 0.88,
    nextColor: 'rgba(240, 225, 200, 0.15)', nextAlpha: 0.15, nextScale: 0.92,
    backdropColor: 'rgba(30, 20, 10, 0.12)', backdropBlur: 18, breathAmplitude: 0.035, breathSpeed: 4.0, highlightLift: 3,
  },
  neon: {
    name: 'Soft Neon', currentFill: 'rgba(210, 200, 240, 0.9)', currentHighlight: '#d8c8ff',
    currentGlow: 'rgba(140, 100, 220, 0.5)', currentGlowSize: 16, currentStroke: 'rgba(200, 180, 255, 0.15)',
    currentStrokeWidth: 0.7, currentShadow: 'rgba(100, 60, 180, 0.2)', currentShadowBlur: 14,
    prevColor: 'rgba(160, 140, 200, 0.2)', prevAlpha: 0.2, prevScale: 0.88,
    nextColor: 'rgba(160, 140, 200, 0.14)', nextAlpha: 0.14, nextScale: 0.92,
    backdropColor: 'rgba(10, 5, 25, 0.15)', backdropBlur: 22, breathAmplitude: 0.045, breathSpeed: 3.2, highlightLift: 4,
  },
};

function easeOutCubic(t: number) { return 1 - Math.pow(1 - t, 3); }
function easeInOutQuad(t: number) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
function lerp(a: number, b: number, t: number) { return a + (b - a) * t; }
function colorWithAlpha(color: string, alpha: number) {
  if (color.startsWith('#')) {
    const raw = color.length === 4
      ? color.slice(1).split('').map((ch) => ch + ch).join('')
      : color.slice(1);
    const value = Number.parseInt(raw, 16);
    if (Number.isFinite(value)) {
      const r = (value >> 16) & 255;
      const g = (value >> 8) & 255;
      const b = value & 255;
      return `rgba(${r}, ${g}, ${b}, ${clamp01(alpha)})`;
    }
  }
  return color;
}

function textShadowColor(style: LyricStyle) {
  return style.shadow.enabled ? style.shadow.color : 'transparent';
}

function textShadowBlur(style: LyricStyle) {
  return style.shadow.enabled ? style.shadow.blur : 0;
}

function textGlowColor(style: LyricStyle) {
  if (style.glow.enabled && style.glow.size > 0) return style.glow.color;
  if (style.highlightMode === 'glow') return style.highlight.secondaryColor;
  return 'transparent';
}

function textGlowSize(style: LyricStyle) {
  if (style.glow.enabled && style.glow.size > 0) return style.glow.size;
  if (style.highlightMode === 'glow') return 18;
  return 0;
}

/** Draws timed lyrics onto a transparent 2D canvas that the compositor lays over the video. */
export class LyricsRenderer {
  private canvas: HTMLCanvasElement | OffscreenCanvas;
  private ctx: CanvasRenderingContext2D;
  private _width = 1920;
  private _height = 1080;

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    this.resize(1920, 1080);
  }

  resize(w: number, h: number) {
    this._width = w;
    this._height = h;
    this.canvas.width = w;
    this.canvas.height = h;
  }

  /** Clears the canvas and draws the lyric state at `currentTime`. */
  render(currentTime: number, lyrics: LyricsData | null, lyricStyle: LyricStyle) {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this._width, this._height);
    if (!lyrics || lyrics.lines.length === 0) return;
    const theme = THEMES[lyricStyle.theme || 'dreamy'];
    // Styles are authored in pixels for a 1080-pixel short side; scale so the preview and any export size match.
    const k = Math.min(this._width, this._height) / 1080;
    ctx.save();
    ctx.setTransform(k, 0, 0, k, 0, 0);
    this.drawLyricsSystem(ctx, this._width / k, this._height / k, currentTime, lyrics, lyricStyle, theme);
    ctx.restore();
  }

  private drawLyricsSystem(
    ctx: CanvasRenderingContext2D,
    w: number, h: number,
    currentTime: number,
    lyrics: LyricsData,
    style: LyricStyle,
    theme: ThemeConfig
  ) {
    const lines = lyrics.lines;
    let ci = -1;
    for (let i = lines.length - 1; i >= 0; i--) {
      if (currentTime >= lines[i].startTime) { ci = i; break; }
    }
    if (ci === -1) return;

    const current = lines[ci];
    const prev = ci > 0 ? lines[ci - 1] : null;
    const next = ci < lines.length - 1 ? lines[ci + 1] : null;
    const { x: baseX, y: baseY } = this.getLyricAnchor(w, h, style);
    const spacing = style.typography.fontSize * style.typography.lineHeight;
    const lineElapsed = currentTime - current.startTime;
    const lineDuration = current.endTime - current.startTime;
    const fadeIn = Math.min(1, lineElapsed / 0.6);
    const fadeOutStart = Math.max(0, lineDuration - 0.6);
    const fadeOut = lineElapsed > fadeOutStart ? 1 - (lineElapsed - fadeOutStart) / 0.6 : 1;
    const lineAlpha = clamp01(Math.min(fadeIn, fadeOut));
    const shake = style.motion.intensity;
    const breathPhase = (currentTime / theme.breathSpeed) * Math.PI * 2;
    const breathScale = 1 + Math.sin(breathPhase) * style.motion.breath * shake;
    const floatY = easeOutCubic(fadeIn) * -style.motion.float * shake;
    const progress = this.getLineProgress(currentTime, current);
    const maxWidth = w * (style.layout.wrapWidth || style.typography.maxWidth);

    ctx.save();
    ctx.translate(baseX, baseY);
    ctx.rotate((style.layout.rotation * Math.PI) / 180);

    switch (style.displayMode) {
      case 'single':
        this.drawCurrentLine(ctx, 0, floatY, current, style, theme, progress, lineAlpha, breathScale, currentTime, maxWidth);
        break;
      case 'stacked':
      case 'paragraph': {
        const startIndex = Math.max(0, ci - 2);
        const windowLines = lines.slice(startIndex, Math.min(lines.length, ci + 3));
        const blockSpacing = spacing * (style.displayMode === 'paragraph' ? 0.78 : 0.95);
        windowLines.forEach((line, offset) => {
          const sourceIndex = startIndex + offset;
          const y = (sourceIndex - ci) * blockSpacing;
          if (sourceIndex === ci) {
            this.drawCurrentLine(ctx, 0, y + floatY, line, style, theme, progress, lineAlpha, breathScale, currentTime, maxWidth);
          } else {
            const distance = Math.max(1, Math.abs(sourceIndex - ci));
            this.drawGhostLine(ctx, 0, y, line.text, style, theme, style.layout.previousNextOpacity / distance, 0.86);
          }
        });
        break;
      }
      case 'typewriter': {
        const transformed = this.transformText(current.text, style);
        const partial: LyricLine = {
          ...current,
          text: transformed.slice(0, Math.max(1, Math.ceil(transformed.length * progress))),
          chars: undefined,
        };
        this.drawCurrentLine(ctx, 0, floatY, partial, style, theme, 1, lineAlpha, breathScale, currentTime, maxWidth);
        break;
      }
      case 'floating':
        this.drawFloatingLine(ctx, 0, floatY, current, style, theme, progress, lineAlpha, currentTime, maxWidth);
        break;
      case 'caption':
        this.drawCaptionLine(ctx, w, current, style, theme, progress, lineAlpha, currentTime);
        break;
      case 'poster':
        this.drawGhostLine(ctx, 0, -spacing * 0.78, current.text, style, theme, 0.18, 0.72);
        this.drawCurrentLine(ctx, 0, floatY, current, style, theme, progress, lineAlpha, breathScale * 1.18, currentTime, maxWidth);
        if (next) this.drawGhostLine(ctx, 0, spacing * 0.9, next.text, style, theme, style.layout.previousNextOpacity * 0.8, 0.76);
        break;
      case 'threeLine':
      default:
        if (prev) this.drawGhostLine(ctx, 0, -spacing, prev.text, style, theme, style.layout.previousNextOpacity, theme.prevScale);
        this.drawCurrentLine(ctx, 0, floatY, current, style, theme, progress, lineAlpha, breathScale, currentTime, maxWidth);
        if (next) {
          const timeToNext = next.startTime - currentTime;
          const nextAlpha = clamp01(1 - timeToNext / 1.5) * style.layout.previousNextOpacity;
          this.drawGhostLine(ctx, 0, spacing, next.text, style, theme, nextAlpha, theme.nextScale);
        }
        break;
    }

    ctx.restore();
  }

  private getLyricAnchor(w: number, h: number, style: LyricStyle) {
    const marginX = w * style.layout.safeMargin;
    const marginY = h * style.layout.safeMargin;
    const anchorY = style.layout.position === 'top'
      ? 0.24
      : style.layout.position === 'bottom' || style.displayMode === 'caption'
        ? 0.76
        : style.layout.position === 'custom'
          ? style.layout.anchorY
          : 0.48;
    const anchorX = style.layout.position === 'custom' ? style.layout.anchorX : 0.5;
    return {
      x: clamp(anchorX * w + style.layout.offsetX, marginX, w - marginX),
      y: clamp(anchorY * h + style.layout.offsetY, marginY, h - marginY),
    };
  }

  private drawGhostLine(
    ctx: CanvasRenderingContext2D,
    x: number, y: number,
    text: string, style: LyricStyle, theme: ThemeConfig,
    alpha: number, scale: number
  ) {
    if (alpha < 0.01) return;
    const fontSize = style.typography.fontSize * scale;
    const font = this.buildFont(style, fontSize, Math.max(200, style.typography.fontWeight - 200));
    const transformed = this.transformText(text, style);

    ctx.save();
    ctx.globalAlpha = alpha * style.fill.opacity;
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = theme.prevColor;
    this.drawSimpleSpacedText(ctx, transformed, x, y, style.typography.letterSpacing, style.typography.wordSpacing);
    ctx.restore();
  }

  private drawCurrentLine(
    ctx: CanvasRenderingContext2D,
    x: number, y: number,
    line: LyricLine,
    style: LyricStyle, theme: ThemeConfig,
    progress: number, lineAlpha: number, breathScale: number,
    currentTime: number,
    maxWidth: number
  ) {
    const text = this.transformText(line.text, style);
    if (!text) return;

    const fontSize = style.typography.fontSize;
    const font = this.buildFont(style, fontSize);
    const letterSpacing = style.typography.letterSpacing;
    const wordSpacing = style.typography.wordSpacing;

    ctx.font = font;
    const lines = this.wrapText(ctx, text, letterSpacing, maxWidth, wordSpacing);
    const lineHeight = fontSize * style.typography.lineHeight;
    const totalHeight = lines.length * lineHeight;
    const startY = y - totalHeight / 2 + lineHeight / 2;

    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
      const lineText = lines[lineIdx];
      const lineY = startY + lineIdx * lineHeight;

      ctx.font = font;
      const lw: number[] = [];
      for (const ch of lineText) {
        lw.push(ctx.measureText(ch).width);
      }
      const lineWidth = this.measureSpacedText(ctx, lineText, letterSpacing, wordSpacing);
      const lineStart = lines.slice(0, lineIdx).join('').length;
      const lineProgress = clamp((progress * text.length - lineStart) / Math.max(1, lineText.length), 0, 1);
      const lineX = this.getAlignedLineStart(x, lineWidth, maxWidth, style.typography.align);

      if (style.layout.backgroundPanel) {
        this.drawRoundedRect(
          ctx,
          x - lineWidth / 2 - fontSize * 0.35,
          lineY - lineHeight * 0.46,
          lineWidth + fontSize * 0.7,
          lineHeight * 0.92,
          style.layout.panelRadius,
          colorWithAlpha(style.layout.panelColor, style.layout.panelOpacity * lineAlpha)
        );
      }

      if (style.highlightMode === 'background') {
        this.drawRoundedRect(
          ctx,
          lineX - fontSize * 0.18,
          lineY - lineHeight * 0.38,
          (lineWidth + fontSize * 0.36) * lineProgress,
          lineHeight * 0.76,
          style.layout.panelRadius,
          colorWithAlpha(style.highlight.backgroundColor, style.highlight.opacity * lineAlpha)
        );
      }

      let cursorX = lineX;
      let charOffset = lineStart;

      for (let i = 0; i < lineText.length; i++) {
        const ch = lineText[i];
        const cw = lw[i];
        const globalIdx = charOffset + i;
        const charCenterX = cursorX + cw / 2;
        let isHighlighted = false;
        let isCurrentChar = false;
        let highlightT = 0;

        if (style.highlightMode === 'off') {
          isHighlighted = false;
        } else if (style.highlightMode === 'line' || style.highlightMode === 'glow') {
          isHighlighted = true;
          isCurrentChar = Math.floor(progress * text.length) === globalIdx;
          highlightT = isCurrentChar ? (progress * text.length) - globalIdx : 1;
        } else if (style.highlightMode === 'word') {
          const word = this.findWordAt(text, Math.floor(progress * text.length));
          isHighlighted = Boolean(word && globalIdx >= word.start && globalIdx < word.end) || globalIdx < Math.floor(progress * text.length);
          isCurrentChar = Boolean(word && globalIdx >= word.start && globalIdx < word.end);
          highlightT = isCurrentChar ? clamp01((progress * text.length - (word?.start ?? 0)) / Math.max(1, (word?.end ?? 1) - (word?.start ?? 0))) : isHighlighted ? 1 : 0;
        } else if (line.chars && line.chars.length > globalIdx) {
          const ct = line.chars[globalIdx];
          isHighlighted = currentTime >= ct.startTime;
          isCurrentChar = currentTime >= ct.startTime && currentTime < ct.endTime;
          if (isCurrentChar) highlightT = (currentTime - ct.startTime) / Math.max(0.01, ct.endTime - ct.startTime);
          else if (isHighlighted) highlightT = 1;
        } else {
          const charProgress = text.length > 0 ? globalIdx / text.length : 0;
          isHighlighted = charProgress < progress;
          const currentCharIdx = Math.floor(progress * text.length);
          isCurrentChar = globalIdx === currentCharIdx;
          if (isCurrentChar) highlightT = (progress * text.length) - currentCharIdx;
          else if (isHighlighted) highlightT = 1;
        }

        ctx.save();
        let charLift = 0;
        let charScale = 1;
        let charX = charCenterX;
        let charY = lineY;
        let blur = 0;
        const intensity = style.motion.intensity;
        const entranceT = easeOutCubic(clamp01(lineAlpha));
        const currentT = easeInOutQuad(isCurrentChar ? highlightT : 0);
        if (isCurrentChar) {
          charLift = lerp(0, -theme.highlightLift - style.motion.bounce * 14, currentT) * intensity;
        }
        if ((isCurrentChar || style.highlightStyle === 'bounce' || style.highlightStyle === 'pop') && style.motion.bounce > 0) {
          const bounceT = isCurrentChar ? currentT : (0.5 + 0.5 * Math.sin(currentTime * 4.5 + globalIdx * 0.18));
          charScale += style.motion.bounce * 0.2 * Math.sin(bounceT * Math.PI) * intensity;
        }
        if (style.motion.pulse > 0) {
          const pulseScope = isCurrentChar || style.highlightStyle === 'pulse' || style.highlightMode === 'line' || style.highlightMode === 'glow';
          if (pulseScope) charScale += style.motion.pulse * 0.18 * (0.5 + 0.5 * Math.sin(currentTime * 8 + globalIdx * 0.2)) * intensity;
        }
        if (style.motion.shake > 0 && (isCurrentChar || style.highlightStyle === 'shake')) {
          charX += Math.sin(currentTime * 70 + globalIdx * 1.7) * style.motion.shake * 10 * intensity;
          charY += Math.cos(currentTime * 61 + globalIdx * 1.3) * style.motion.shake * 3 * intensity;
        }
        if (style.motion.blurIn > 0) {
          blur = Math.max(blur, (1 - entranceT) * style.motion.blurIn * 10 * intensity);
          if (isCurrentChar && style.highlightStyle === 'blurIn') blur = Math.max(blur, (1 - currentT) * style.motion.blurIn * 8 * intensity);
        }
        if (style.motion.scatter > 0) {
          const scatterT = style.highlightStyle === 'scatter' && isCurrentChar ? 1 - currentT : 1 - entranceT;
          charX += Math.sin(globalIdx * 9.7) * scatterT * style.motion.scatter * 42 * intensity;
          charY += Math.cos(globalIdx * 4.1) * scatterT * style.motion.scatter * 32 * intensity;
        }

        const finalScale = breathScale * charScale;
        ctx.translate(charX, charY + charLift);
        ctx.scale(finalScale, finalScale);
        ctx.translate(-charX, -(charY + charLift));
        ctx.globalAlpha = lineAlpha * style.fill.opacity;
        ctx.font = font;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.globalCompositeOperation = style.fill.blendMode;
        ctx.shadowColor = textShadowColor(style);
        ctx.shadowBlur = textShadowBlur(style);
        ctx.shadowOffsetX = style.shadow.enabled ? style.shadow.offsetX : 0;
        ctx.shadowOffsetY = style.shadow.enabled ? style.shadow.offsetY : 0;
        if (blur > 0) ctx.filter = `blur(${blur.toFixed(2)}px)`;

        const baseFill = this.getTextFill(ctx, style, false, charX, charY, lineWidth, currentTime) || theme.currentFill;
        const highlightFill = this.getTextFill(ctx, style, true, charX, charY, lineWidth, currentTime);
        const finalFill = isHighlighted ? highlightFill : baseFill;

        if (style.glow.enabled && style.glow.size > 0) {
          ctx.save();
          ctx.globalCompositeOperation = 'screen';
          ctx.globalAlpha = lineAlpha * style.fill.opacity * (isHighlighted ? 0.72 : 0.46);
          ctx.shadowColor = style.glow.color;
          ctx.shadowBlur = style.glow.size * (isCurrentChar ? 1.35 : isHighlighted ? 0.95 : 0.7);
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 0;
          ctx.fillStyle = style.glow.color;
          ctx.fillText(ch, charX, charY + charLift);
          ctx.restore();
        }

        if (style.stroke.enabled && style.stroke.width > 0) {
          ctx.strokeStyle = style.stroke.color;
          ctx.lineWidth = style.stroke.width;
          ctx.lineJoin = 'round';
          ctx.strokeText(ch, charX, charY + charLift);
        }

        if (isHighlighted) {
          const glowSize = textGlowSize(style);
          ctx.globalAlpha = lineAlpha * style.highlight.opacity;
          ctx.shadowColor = glowSize > 0 ? textGlowColor(style) : textShadowColor(style);
          ctx.shadowBlur = glowSize > 0 ? glowSize * (isCurrentChar ? 1.2 : 0.65) : textShadowBlur(style);
          ctx.fillStyle = highlightFill;
        } else {
          ctx.shadowColor = textShadowColor(style);
          ctx.shadowBlur = textShadowBlur(style);
          ctx.fillStyle = baseFill;
        }

        if (isHighlighted && style.motion.fadeTrail > 0) {
          ctx.save();
          ctx.globalAlpha *= style.motion.fadeTrail * 0.35;
          ctx.shadowBlur = 0;
          ctx.fillStyle = finalFill;
          const trail = 10 + style.motion.fadeTrail * 18;
          ctx.fillText(ch, charX - trail, charY + charLift);
          ctx.fillText(ch, charX - trail * 2, charY + charLift);
          ctx.restore();
        }

        if (isCurrentChar && style.motion.chromaticSplit > 0) {
          ctx.save();
          ctx.globalCompositeOperation = 'screen';
          ctx.globalAlpha *= 0.45;
          ctx.fillStyle = '#ff3366';
          ctx.fillText(ch, charX - style.motion.chromaticSplit * 10, charY + charLift);
          ctx.fillStyle = '#33ddff';
          ctx.fillText(ch, charX + style.motion.chromaticSplit * 10, charY + charLift);
          ctx.restore();
        }

        if (style.highlightStyle === 'neonFlash' && isCurrentChar) {
          ctx.save();
          ctx.globalCompositeOperation = 'screen';
          ctx.globalAlpha = lineAlpha * style.highlight.opacity * (0.28 + 0.28 * Math.sin(currentTime * 22));
          ctx.shadowColor = style.highlight.secondaryColor;
          ctx.shadowBlur = Math.max(textGlowSize(style), 18) * 1.8;
          ctx.fillStyle = style.highlight.secondaryColor;
          ctx.fillText(ch, charX, charY + charLift);
          ctx.restore();
        }

        if (style.highlightStyle === 'handwritten' && isHighlighted) {
          ctx.save();
          ctx.globalAlpha = lineAlpha * style.highlight.opacity * 0.42;
          ctx.strokeStyle = style.highlight.underlineColor;
          ctx.lineWidth = Math.max(1.5, fontSize * 0.035);
          ctx.lineCap = 'round';
          const scribbleY = charY + charLift + fontSize * 0.42;
          ctx.beginPath();
          ctx.moveTo(charX - cw * 0.52, scribbleY);
          ctx.quadraticCurveTo(charX, scribbleY + Math.sin(globalIdx * 1.7 + currentTime * 4) * 4, charX + cw * 0.52, scribbleY);
          ctx.stroke();
          ctx.restore();
        }

        ctx.fillText(ch, charX, charY + charLift);
        ctx.restore();
        cursorX += cw + letterSpacing + (ch === ' ' ? wordSpacing : 0);
      }

      if (style.highlightMode === 'underline') {
        ctx.save();
        ctx.globalAlpha = lineAlpha * style.highlight.opacity;
        ctx.strokeStyle = style.highlight.underlineColor;
        ctx.lineWidth = Math.max(2, fontSize * 0.05);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(lineX, lineY + lineHeight * 0.38);
        ctx.lineTo(lineX + lineWidth * lineProgress, lineY + lineHeight * 0.38);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  private drawFloatingLine(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    line: LyricLine,
    style: LyricStyle,
    theme: ThemeConfig,
    progress: number,
    alpha: number,
    currentTime: number,
    maxWidth: number
  ) {
    const text = this.transformText(line.text, style);
    const words = text.split(/(\s+)/).filter(Boolean);
    const font = this.buildFont(style, style.typography.fontSize);
    ctx.save();
    ctx.font = font;
    let cursor = x - Math.min(maxWidth, this.measureSpacedText(ctx, text, style.typography.letterSpacing, style.typography.wordSpacing)) / 2;
    words.forEach((word, index) => {
      const width = this.measureSpacedText(ctx, word, style.typography.letterSpacing, style.typography.wordSpacing);
      const wordCenter = cursor + width / 2;
      const float = Math.sin(currentTime * 1.7 + index * 1.9) * style.motion.float;
      const wordLine: LyricLine = { ...line, text: word, chars: undefined };
      this.drawCurrentLine(ctx, wordCenter - x, y + float, wordLine, style, theme, progress, alpha, 1, currentTime, Math.max(width + 20, style.typography.fontSize));
      cursor += width + style.typography.wordSpacing + style.typography.fontSize * 0.22;
    });
    ctx.restore();
  }

  private drawCaptionLine(
    ctx: CanvasRenderingContext2D,
    w: number,
    line: LyricLine,
    style: LyricStyle,
    theme: ThemeConfig,
    progress: number,
    alpha: number,
    currentTime: number
  ) {
    const panelW = w * 0.82;
    const panelH = style.typography.fontSize * style.typography.lineHeight * 1.25;
    const y = 0;
    this.drawRoundedRect(ctx, -panelW / 2, y - panelH / 2, panelW, panelH, style.layout.panelRadius || 8, colorWithAlpha(style.layout.panelColor, Math.max(0.45, style.layout.panelOpacity) * alpha));
    this.drawCurrentLine(ctx, 0, y, line, style, theme, progress, alpha, 1, currentTime, panelW * 0.9);
  }

  private buildFont(style: LyricStyle, fontSize = style.typography.fontSize, fontWeight = style.typography.fontWeight) {
    const italic = style.typography.italic ? 'italic ' : '';
    return `${italic}${fontWeight} ${fontSize}px "${style.typography.fontFamily}", "Noto Sans SC", sans-serif`;
  }

  private transformText(text: string, style: LyricStyle) {
    switch (style.typography.transform) {
      case 'uppercase': return text.toUpperCase();
      case 'lowercase': return text.toLowerCase();
      case 'title': return text.replace(/\S+/g, (word) => word[0]?.toUpperCase() + word.slice(1).toLowerCase());
      default: return text;
    }
  }

  private getTextFill(ctx: CanvasRenderingContext2D, style: LyricStyle, highlighted: boolean, x: number, y: number, width: number, currentTime: number) {
    const primary = highlighted ? style.highlight.color : style.fill.color;
    const secondary = highlighted ? style.highlight.secondaryColor : style.fill.secondaryColor;
    if (style.fill.mode === 'gradient') {
      const grad = ctx.createLinearGradient(x - width / 2, y, x + width / 2, y);
      grad.addColorStop(0, primary);
      grad.addColorStop(1, secondary);
      return grad;
    }
    if (style.fill.mode === 'shine') {
      const grad = ctx.createLinearGradient(x - width / 2, y, x + width / 2, y);
      const shine = (Math.sin(currentTime * 1.8) + 1) / 2;
      grad.addColorStop(0, primary);
      grad.addColorStop(clamp(shine - 0.12, 0, 1), primary);
      grad.addColorStop(shine, '#ffffff');
      grad.addColorStop(clamp(shine + 0.12, 0, 1), secondary);
      grad.addColorStop(1, primary);
      return grad;
    }
    return primary;
  }

  private drawSimpleSpacedText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, letterSpacing: number, wordSpacing: number) {
    const width = this.measureSpacedText(ctx, text, letterSpacing, wordSpacing);
    let cursor = x - width / 2;
    for (const ch of text) {
      const cw = ctx.measureText(ch).width;
      ctx.fillText(ch, cursor + cw / 2, y);
      cursor += cw + letterSpacing + (ch === ' ' ? wordSpacing : 0);
    }
  }

  private measureSpacedText(ctx: CanvasRenderingContext2D, text: string, letterSpacing: number, wordSpacing: number) {
    let total = 0;
    for (let i = 0; i < text.length; i++) {
      total += ctx.measureText(text[i]).width;
      if (i < text.length - 1) total += letterSpacing + (text[i] === ' ' ? wordSpacing : 0);
    }
    return total;
  }

  private getAlignedLineStart(x: number, lineWidth: number, maxWidth: number, align: CanvasTextAlign) {
    if (align === 'left' || align === 'start') return x - maxWidth / 2;
    if (align === 'right' || align === 'end') return x + maxWidth / 2 - lineWidth;
    return x - lineWidth / 2;
  }

  private findWordAt(text: string, index: number) {
    const matches = text.matchAll(/\S+/g);
    for (const match of matches) {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      if (index >= start && index <= end) return { start, end };
    }
    return null;
  }

  private drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number, fill: string) {
    const r = Math.min(radius, w / 2, h / 2);
    ctx.save();
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.fill();
    ctx.restore();
  }

  private wrapText(ctx: CanvasRenderingContext2D, text: string, letterSpacing: number, maxWidth: number, wordSpacing = 0): string[] {
    if (this.measureSpacedText(ctx, text, letterSpacing, wordSpacing) <= maxWidth) return [text];

    const tokens = text.match(/\S+\s*/g);
    if (!tokens || tokens.length === 0) return [text];

    const result: string[] = [];
    let currentLine = '';

    for (const token of tokens) {
      const candidate = currentLine + token;
      if (currentLine && this.measureSpacedText(ctx, candidate, letterSpacing, wordSpacing) > maxWidth) {
        result.push(currentLine);
        currentLine = token;
      } else {
        currentLine = candidate;
      }
    }

    if (currentLine) result.push(currentLine);
    return result;
  }

  private getLineProgress(currentTime: number, line: LyricLine): number {
    if (line.chars && line.chars.length > 0) {
      let highlighted = 0;
      for (const c of line.chars) {
        if (currentTime >= c.startTime) {
          highlighted++;
          if (currentTime < c.endTime) {
            highlighted -= 1 - (currentTime - c.startTime) / (c.endTime - c.startTime);
            break;
          }
        }
      }
      return highlighted / line.chars.length;
    }
    const duration = line.endTime - line.startTime;
    if (duration <= 0) return 1;
    return Math.min(1, (currentTime - line.startTime) / duration);
  }

  get width() { return this._width; }
  get height() { return this._height; }
}

export { THEMES };
