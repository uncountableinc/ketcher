import { Render, ReStruct } from 'application/render';
import {
  clearTextMetricCache,
  createTextMetricSpec,
  enableBatchedTextMetrics,
  getTextMetricKey,
  measureUncachedTextSpecs,
  RAPHAEL_DEFAULT_TEXT_STYLE,
  type TextMetricStyle,
} from 'application/render/batchedTextMetrics';
import { collectStructTextSpecs } from 'application/render/collectStructTextSpecs';
import defaultOptions from 'application/render/options';
import type { RenderOptions } from 'application/render/render.types';
import { AttachmentPoints, Atom, SGroup, Struct, Vec2 } from 'domain/entities';

const ORIGINAL_GET_BBOX = SVGElement.prototype.getBBox;
const ORIGINAL_CREATE_SVG_MATRIX = SVGSVGElement.prototype.createSVGMatrix;

function installSvgDomMetrics(onGetBBox: (element: SVGElement) => void) {
  Object.defineProperty(SVGSVGElement.prototype, 'createSVGMatrix', {
    configurable: true,
    value: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
  });
  Object.defineProperty(SVGElement.prototype, 'getBBox', {
    configurable: true,
    value(this: SVGElement) {
      onGetBBox(this);
      const width = Math.max(1, this.textContent?.length ?? 0) * 6;
      return { x: -width / 2, y: -8, width, height: 11 };
    },
  });
}

function addSGroup(struct: Struct, type: string, atomId: number): SGroup {
  const sgroup = new SGroup(type);
  sgroup.atoms = [atomId];
  struct.atomAddToSGroup(struct.sgroups.add(sgroup), atomId);
  return sgroup;
}

function buildStruct(): Struct {
  const struct = new Struct();
  const atomIds = [
    new Atom({ label: 'N', pp: new Vec2(0, 0), charge: 1, isotope: 15 }),
    new Atom({ label: 'O', pp: new Vec2(2, 0), charge: -2 }),
    new Atom({ label: 'C', pp: new Vec2(4, 0), alias: 'LongAliasName' }),
    new Atom({ label: 'R#', pp: new Vec2(6, 0), rglabel: 5 }),
    new Atom({ label: 'C', pp: new Vec2(8, 0), explicitValence: 3 }),
    new Atom({ label: 'Pol', pp: new Vec2(10, 0) }),
    new Atom({
      label: 'C',
      pp: new Vec2(12, 0),
      attachmentPoints: AttachmentPoints.BothSides,
    }),
  ].map((atom) => struct.atoms.add(atom));
  const dataSGroup = addSGroup(struct, 'DAT', atomIds[4]);
  Object.assign(dataSGroup.data, { fieldValue: 'pH 7', absolute: true });
  struct.initHalfBonds();
  struct.initNeighbors();
  struct.setImplicitHydrogen();
  return struct;
}

describe('collectStructTextSpecs', () => {
  const options = defaultOptions({});
  const label = { font: options.font, fontSize: options.fontszInPx };
  const sub = { font: options.font, fontSize: options.fontszsubInPx };
  const attachmentPoint = { ...label, fontSize: options.fontszInPx * 0.9 };
  const keyOf = (text: string, style: TextMetricStyle) =>
    getTextMetricKey(createTextMetricSpec(text, style));

  beforeEach(() => clearTextMetricCache());
  afterEach(() => {
    Object.defineProperty(SVGElement.prototype, 'getBBox', {
      configurable: true,
      value: ORIGINAL_GET_BBOX,
    });
    Object.defineProperty(SVGSVGElement.prototype, 'createSVGMatrix', {
      configurable: true,
      value: ORIGINAL_CREATE_SVG_MATRIX,
    });
  });

  it('collects every label form with the initial and final Raphael styles', () => {
    const struct = buildStruct();
    Object.assign(addSGroup(struct, 'SUP', 0).data, { name: 'Boc' });
    Object.assign(addSGroup(struct, 'MUL', 1).data, { mul: 3 });
    addSGroup(struct, 'SRU', 2);

    const specs = collectStructTextSpecs(struct, options);
    const keys = new Set(specs.map(getTextMetricKey));
    const expected: Array<[string, TextMetricStyle]> = [
      ['N', label],
      ['H', label],
      ['4', sub],
      ['15', sub],
      ['+', sub],
      ['2\u2013', sub],
      ['LongAlia...', label],
      ['R1R3', label],
      ['(III)', sub],
      ['Pol', { ...label, fontStyle: 'italic' }],
      ['Boc', { ...label, fontWeight: '700' }],
      ['Boc', { ...sub, fontStyle: 'italic' }],
      ['3', sub],
      ['n', sub],
      ['HT', sub],
      ['pH 7', sub],
      ['1', attachmentPoint],
      ['2', attachmentPoint],
    ];

    expect(keys.size).toBe(specs.length);
    for (const [text, style] of expected) {
      expect(keys).toContain(keyOf(text, style));
      expect(keys).toContain(keyOf(text, RAPHAEL_DEFAULT_TEXT_STYLE));
    }
  });

  it('lets a batched paper draw every collected label without a DOM text measurement', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const measuredTexts: SVGElement[] = [];
    installSvgDomMetrics((element) => {
      if (element.tagName === 'text') {
        measuredTexts.push(element);
      }
    });
    const struct = buildStruct();
    const render = new Render(container, {
      microModeScale: 20,
      width: 300,
      height: 100,
    } as RenderOptions);
    enableBatchedTextMetrics(render.paper);
    measureUncachedTextSpecs(collectStructTextSpecs(struct, render.options));
    measuredTexts.length = 0;

    const restruct = new ReStruct(struct, render);
    render.ctab = restruct;
    restruct.update(true);

    expect(container.querySelectorAll('text').length).toBeGreaterThan(8);
    expect(measuredTexts).toHaveLength(0);
    container.remove();
  });
});
