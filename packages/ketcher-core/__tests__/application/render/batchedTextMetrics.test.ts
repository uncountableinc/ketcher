import defaultOptions from 'application/render/options';
import Raphael from 'application/render/raphael-ext';
import {
  clearTextMetricCache,
  disableBatchedTextMetrics,
  enableBatchedTextMetrics,
  getBatchedTextElementBBox,
  measureUncachedTextSpecs,
  normalizeFontFamily,
  normalizeFontSize,
  TEXT_METRIC_CACHE_LIMIT,
  type TextMetricSpec,
} from 'application/render/batchedTextMetrics';

const ORIGINAL_GET_BBOX = SVGElement.prototype.getBBox;
const ORIGINAL_CREATE_SVG_MATRIX = SVGSVGElement.prototype.createSVGMatrix;

function installSvgDomMetrics(onGetBBox?: (element: SVGElement) => void): void {
  Object.defineProperty(SVGSVGElement.prototype, 'createSVGMatrix', {
    configurable: true,
    value: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
  });
  Object.defineProperty(SVGElement.prototype, 'getBBox', {
    configurable: true,
    value(this: SVGElement) {
      onGetBBox?.(this);
      const text = this.textContent ?? '';
      const fontSize = Number.parseInt(
        this.style.fontSize || this.getAttribute('font-size') || '10',
        10,
      );
      const x = Number.parseFloat(this.getAttribute('x') || '0');
      const y = Number.parseFloat(this.getAttribute('y') || '0');
      const dy =
        Number.parseFloat(
          this.getElementsByTagName('tspan')[0]?.getAttribute('dy') || '0',
        ) || 0;
      const width = Math.max(1, text.length) * fontSize * 0.6;
      return {
        x: x - width / 2,
        y: y - fontSize * 0.8 + dy,
        width,
        height: fontSize * 1.1,
      };
    },
  });
}

function restoreProperty(
  prototype: object,
  propertyName: string,
  originalValue: unknown,
): void {
  if (originalValue === undefined) {
    Reflect.deleteProperty(prototype, propertyName);
  } else {
    Object.defineProperty(prototype, propertyName, {
      configurable: true,
      value: originalValue,
    });
  }
}

function makeSpec(text: string, fontSize: number): TextMetricSpec {
  return {
    text,
    fontFamily: 'Arial',
    fontSize,
    fontStyle: 'normal',
    fontWeight: '400',
    textAnchor: 'middle',
    textRendering: '',
  };
}

function makeFillerSpecs(count: number): TextMetricSpec[] {
  return Array.from({ length: count }, (_, index) =>
    makeSpec(`L${index}`, 10),
  );
}

describe('batchedTextMetrics', () => {
  beforeEach(() => clearTextMetricCache());
  afterEach(() => {
    restoreProperty(SVGElement.prototype, 'getBBox', ORIGINAL_GET_BBOX);
    restoreProperty(
      SVGSVGElement.prototype,
      'createSVGMatrix',
      ORIGINAL_CREATE_SVG_MATRIX,
    );
    jest.restoreAllMocks();
  });

  it('measures uncached labels in one hidden SVG pass and reuses the session cache', () => {
    installSvgDomMetrics();
    const specs = [
      makeSpec('O', 10),
      makeSpec('O', 32),
      makeSpec('N', 10),
      makeSpec('N', 32),
      makeSpec('O', 32),
    ];

    const appendSpy = jest.spyOn(document.body, 'appendChild');
    expect(measureUncachedTextSpecs(specs)).toBe(4);
    expect(measureUncachedTextSpecs(specs)).toBe(0);
    expect(appendSpy).toHaveBeenCalledTimes(1);
    expect(document.body.querySelectorAll('svg')).toHaveLength(0);
  });

  it('serves dy-adjusted boxes on batched papers, falls back on misses, and keeps live papers untouched', () => {
    const domBBoxElements: SVGElement[] = [];
    installSvgDomMetrics((element) => domBBoxElements.push(element));
    if (!Raphael) {
      throw new Error('Raphael failed to initialize');
    }

    const options = defaultOptions({});
    const fontFamily = normalizeFontFamily(options.font, true);
    const labelSize = normalizeFontSize(options.fontszInPx);
    measureUncachedTextSpecs([
      makeSpec('O', 10),
      { ...makeSpec('O', labelSize), fontFamily },
    ]);
    domBBoxElements.length = 0;

    const liveContainer = document.createElement('div');
    const batchContainer = document.createElement('div');
    const livePaper = new Raphael(liveContainer, 100, 100);
    const batchPaper = new Raphael(batchContainer, 100, 100);
    enableBatchedTextMetrics(batchPaper);

    const style = { font: options.font, 'font-size': options.fontszInPx };
    const liveText = livePaper.text(50, 60, 'O').attr(style);
    const batchText = batchPaper.text(50, 60, 'O').attr(style);

    expect(
      domBBoxElements.some((element) => liveContainer.contains(element)),
    ).toBe(true);
    expect(
      domBBoxElements.some((element) => batchContainer.contains(element)),
    ).toBe(false);
    expect(batchText.getBBox()).toEqual(liveText.getBBox());
    expect(
      batchText.node.getElementsByTagName('tspan')[0]?.getAttribute('dy'),
    ).toBe(liveText.node.getElementsByTagName('tspan')[0]?.getAttribute('dy'));

    const fallbackBox = batchPaper.text(20, 30, 'Se').attr(style).getBBox();
    expect(fallbackBox.width).toBeGreaterThan(0);
    expect(fallbackBox.y).toBeCloseTo(30 - fallbackBox.height / 2, 6);

    disableBatchedTextMetrics(batchPaper);
    batchPaper.text(20, 30, 'Cl').attr(style).getBBox();
    expect(
      domBBoxElements.some((element) => batchContainer.contains(element)),
    ).toBe(true);
  });

  it('evicts the oldest metric when the session cache exceeds its limit', () => {
    installSvgDomMetrics();
    const firstSpec = makeSpec('First', 10);

    expect(measureUncachedTextSpecs([firstSpec])).toBe(1);
    expect(
      measureUncachedTextSpecs(makeFillerSpecs(TEXT_METRIC_CACHE_LIMIT)),
    ).toBe(TEXT_METRIC_CACHE_LIMIT);

    expect(measureUncachedTextSpecs([makeSpec('L0', 10)])).toBe(0);
    expect(measureUncachedTextSpecs([firstSpec])).toBe(1);
  });

  it('keeps a metric that a batched bbox read used before the overflow', () => {
    installSvgDomMetrics();
    const readSpec = makeSpec('Read', 10);
    const unreadSpec = makeSpec('Unread', 10);
    measureUncachedTextSpecs([readSpec, unreadSpec]);
    measureUncachedTextSpecs(makeFillerSpecs(TEXT_METRIC_CACHE_LIMIT - 2));

    const readBox = getBatchedTextElementBBox({
      attrs: { text: 'Read', 'font-family': 'Arial', 'font-size': 10 },
      node: {
        style: {},
        getAttribute: () => null,
        getElementsByTagName: () => [],
        ownerDocument: document,
      },
    });
    expect(readBox).toBeDefined();

    expect(measureUncachedTextSpecs([makeSpec('Overflow', 10)])).toBe(1);
    expect(measureUncachedTextSpecs([readSpec])).toBe(0);
    expect(measureUncachedTextSpecs([unreadSpec])).toBe(1);
  });
});
