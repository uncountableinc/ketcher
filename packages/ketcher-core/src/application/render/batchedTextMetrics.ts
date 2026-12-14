import type { RaphaelPaper } from 'raphael';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const MEASUREMENT_SVG_SIZE = '200';
const MEASUREMENT_SVG_STYLE =
  'position:fixed;left:-9999px;top:-9999px;visibility:hidden;pointer-events:none';
const RAPHAEL_TEXT_LEADING = 1.2;
const DEFAULT_FONT_FAMILY = 'Arial';
const DEFAULT_FONT_SIZE = 10;
const DEFAULT_FONT_STYLE = 'normal';
const DEFAULT_FONT_WEIGHT = '400';
const DEFAULT_TEXT_ANCHOR = 'middle';
const QUOTED_FONT_REGEX = /^(["'])([^"']+)\1$/;

export interface TextMetricSpec {
  text: string;
  fontFamily: string;
  fontSize: number;
  fontStyle: string;
  fontWeight: string;
  textAnchor: string;
  textRendering: string;
}

export interface TextMetricStyle {
  font?: string;
  fontFamily?: string;
  fontSize?: number | string;
  fontStyle?: string;
  fontWeight?: number | string;
  textAnchor?: string;
  textRendering?: string;
}

export const RAPHAEL_DEFAULT_TEXT_STYLE: TextMetricStyle = {
  fontFamily: DEFAULT_FONT_FAMILY,
  fontSize: DEFAULT_FONT_SIZE,
};

export interface TextMetric {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RaphaelTextElementLike {
  type?: string;
  paper?: RaphaelPaper;
  attrs?: Record<string, string | number | undefined>;
  node?: {
    style?: { fontSize?: string; fontStyle?: string; fontWeight?: string };
    getAttribute: (name: string) => string | null;
    getElementsByTagName: (name: string) => ArrayLike<Element>;
    ownerDocument: Document | null;
  };
}

export const TEXT_METRIC_CACHE_LIMIT = 5000;

class TextMetricCache {
  private readonly entries = new Map<string, TextMetric>();

  has(key: string): boolean {
    return this.entries.has(key);
  }

  get(key: string): TextMetric | undefined {
    const metric = this.entries.get(key);
    if (metric === undefined) {
      return undefined;
    }

    this.entries.delete(key);
    this.entries.set(key, metric);
    return metric;
  }

  set(key: string, metric: TextMetric): void {
    this.entries.delete(key);
    this.entries.set(key, metric);

    while (this.entries.size > TEXT_METRIC_CACHE_LIMIT) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) {
        return;
      }
      this.entries.delete(oldestKey);
    }
  }

  clear(): void {
    this.entries.clear();
  }
}

const sessionTextMetricCache = new TextMetricCache();
const batchedTextMetricsPapers = new WeakSet<RaphaelPaper>();

export function normalizeFontFamily(
  rawValue: string | undefined,
  fromFontShorthand = false,
): string {
  const source =
    fromFontShorthand && rawValue?.includes(' ')
      ? rawValue.slice(rawValue.indexOf(' ') + 1)
      : (rawValue ?? '');
  const trimmed = source.trim();
  const quotedMatch = QUOTED_FONT_REGEX.exec(trimmed);
  return (quotedMatch ? quotedMatch[2] : trimmed) || DEFAULT_FONT_FAMILY;
}

export function normalizeFontSize(value: number | string | undefined): number {
  const parsed = value === undefined ? NaN : Number.parseInt(String(value), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_FONT_SIZE;
}

export function createTextMetricSpec(
  text: string,
  style: TextMetricStyle,
): TextMetricSpec {
  const rawStyle = style.fontStyle ?? '';
  const rawWeight = style.fontWeight;
  return {
    text,
    fontFamily: style.font
      ? normalizeFontFamily(style.font, true)
      : normalizeFontFamily(style.fontFamily),
    fontSize: normalizeFontSize(style.fontSize),
    fontStyle:
      !rawStyle || rawStyle === DEFAULT_FONT_STYLE
        ? DEFAULT_FONT_STYLE
        : rawStyle.toLowerCase(),
    fontWeight:
      rawWeight === 'bold'
        ? '700'
        : !rawWeight || rawWeight === 'normal'
          ? DEFAULT_FONT_WEIGHT
          : String(rawWeight),
    textAnchor: style.textAnchor || DEFAULT_TEXT_ANCHOR,
    textRendering: style.textRendering ?? '',
  };
}

export function getTextMetricKey(spec: TextMetricSpec): string {
  return `${spec.fontFamily}|${spec.fontSize}|${spec.fontStyle}|${spec.fontWeight}|${spec.textAnchor}|${spec.textRendering}|${spec.text}`;
}

export function clearTextMetricCache(): void {
  sessionTextMetricCache.clear();
}

export function enableBatchedTextMetrics(paper: RaphaelPaper): void {
  batchedTextMetricsPapers.add(paper);
}

export function disableBatchedTextMetrics(paper: RaphaelPaper): void {
  batchedTextMetricsPapers.delete(paper);
}

export function isBatchedTextMetricsPaper(
  paper: RaphaelPaper | undefined,
): boolean {
  return paper !== undefined && batchedTextMetricsPapers.has(paper);
}

export function measureUncachedTextSpecs(
  specs: readonly TextMetricSpec[],
  targetDocument: Document | null | undefined = globalThis.document,
): number {
  const uncachedByKey = new Map<string, TextMetricSpec>();
  for (const spec of specs) {
    const key = getTextMetricKey(spec);
    if (!sessionTextMetricCache.has(key) && !uncachedByKey.has(key)) {
      uncachedByKey.set(key, spec);
    }
  }
  const mountParent = targetDocument
    ? (targetDocument.body ?? targetDocument.documentElement)
    : null;
  if (uncachedByKey.size === 0 || !targetDocument || !mountParent) {
    return 0;
  }

  const measurementSvg = targetDocument.createElementNS(SVG_NAMESPACE, 'svg');
  measurementSvg.setAttribute('width', MEASUREMENT_SVG_SIZE);
  measurementSvg.setAttribute('height', MEASUREMENT_SVG_SIZE);
  measurementSvg.setAttribute('style', MEASUREMENT_SVG_STYLE);

  const pendingElements: Array<{ key: string; element: SVGTextElement }> = [];
  uncachedByKey.forEach((spec, key) => {
    const textElement = targetDocument.createElementNS(SVG_NAMESPACE, 'text');
    const fontSizePx = `${spec.fontSize}px`;
    Object.assign(textElement.style, {
      fontFamily: spec.fontFamily,
      fontSize: fontSizePx,
      fontStyle: spec.fontStyle,
      fontWeight: spec.fontWeight,
    });
    textElement.setAttribute('x', '0');
    textElement.setAttribute('y', '0');
    textElement.setAttribute('text-anchor', spec.textAnchor);
    textElement.setAttribute('font-size', fontSizePx);
    if (spec.textRendering) {
      textElement.setAttribute('text-rendering', spec.textRendering);
    }
    spec.text.split('\n').forEach((line, lineIndex) => {
      const tspan = targetDocument.createElementNS(SVG_NAMESPACE, 'tspan');
      if (lineIndex > 0) {
        tspan.setAttribute('dy', String(spec.fontSize * RAPHAEL_TEXT_LEADING));
        tspan.setAttribute('x', '0');
      }
      tspan.appendChild(targetDocument.createTextNode(line));
      textElement.appendChild(tspan);
    });
    measurementSvg.appendChild(textElement);
    pendingElements.push({ key, element: textElement });
  });

  mountParent.appendChild(measurementSvg);
  let measuredCount = 0;
  try {
    for (const { key, element } of pendingElements) {
      if (typeof element.getBBox !== 'function') {
        break;
      }
      const { x, y, width, height } = element.getBBox();
      sessionTextMetricCache.set(key, { x, y, width, height });
      measuredCount += 1;
    }
  } finally {
    measurementSvg.remove();
  }
  return measuredCount;
}

export function getBatchedTextElementBBox(
  element: RaphaelTextElementLike,
): TextMetric | undefined {
  const { attrs, node } = element;
  const spec = createTextMetricSpec(String(attrs?.text ?? ''), {
    font: attrs?.font ? String(attrs.font) : undefined,
    fontFamily:
      attrs?.['font-family'] !== undefined
        ? String(attrs['font-family'])
        : undefined,
    fontSize: node?.style?.fontSize || attrs?.['font-size'],
    fontStyle: String(attrs?.['font-style'] || node?.style?.fontStyle || ''),
    fontWeight: attrs?.['font-weight'] ?? node?.style?.fontWeight,
    textAnchor: String(
      attrs?.['text-anchor'] || node?.getAttribute('text-anchor') || '',
    ),
    textRendering: node?.getAttribute('text-rendering') || '',
  });

  const key = getTextMetricKey(spec);
  let metric = sessionTextMetricCache.get(key);
  if (!metric) {
    measureUncachedTextSpecs([spec], node?.ownerDocument);
    metric = sessionTextMetricCache.get(key);
  }
  if (!metric) {
    return undefined;
  }

  const rawX = Number(attrs?.x ?? 0);
  const rawY = Number(attrs?.y ?? 0);
  const rawDy = Number.parseFloat(
    node?.getElementsByTagName('tspan')[0]?.getAttribute('dy') || '0',
  );
  return {
    x: (Number.isFinite(rawX) ? rawX : 0) + metric.x,
    y:
      (Number.isFinite(rawY) ? rawY : 0) +
      metric.y +
      (Number.isFinite(rawDy) ? rawDy : 0),
    width: metric.width,
    height: metric.height,
  };
}
