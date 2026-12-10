import defaultOptions from 'application/render/options';
import Raphael from 'application/render/raphael-ext';
import {
  clearTextMetricCache,
  disableBatchedTextMetrics,
  enableBatchedTextMetrics,
  measureUncachedTextSpecs,
  normalizeFontFamily,
  normalizeFontSize,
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
});
