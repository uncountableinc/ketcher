import ReSGroup from 'application/render/restruct/resgroup';
import ReStruct from 'application/render/restruct/restruct';
import { Render } from 'application/render/raphaelRender';
import { Atom, SGroup, Struct, Vec2 } from 'domain/entities';
import type { RenderOptions } from 'application/render/render.types';
import draw from 'application/render/draw';
import { KetSerializer } from 'domain/serializers';

import { twoCarbonKet } from './fixtures';

const renderOptions = {
  microModeScale: 20,
  width: 100,
  height: 100,
} as RenderOptions;

beforeAll(() => {
  const svgSvgElement = SVGSVGElement.prototype as SVGSVGElement & {
    createSVGMatrix: () => DOMMatrix;
    createSVGPoint: () => DOMPoint;
  };
  const identity = {
    a: 1,
    b: 0,
    c: 0,
    d: 1,
    e: 0,
    f: 0,
    inverse() {
      return this;
    },
    multiply() {
      return this;
    },
    translate() {
      return this;
    },
    scale() {
      return this;
    },
    rotate() {
      return this;
    },
  };
  svgSvgElement.createSVGMatrix = () => identity as unknown as DOMMatrix;
  svgSvgElement.createSVGPoint = () =>
    ({
      x: 0,
      y: 0,
      matrixTransform() {
        return this;
      },
    }) as unknown as DOMPoint;
  SVGElement.prototype.getBBox = () =>
    ({ x: 0, y: 0, width: 0, height: 0 }) as DOMRect;
});

function registerInForest(struct: Struct) {
  struct.sgroups.forEach((sgroup, id) => {
    sgroup.id = id;
  });
  struct.sgroups.forEach((sgroup) => struct.sGroupForest.insert(sgroup));
}

function mixtureWithOneComponentFixture() {
  const struct = new Struct();
  const atomIds = [0, 4].map((x) =>
    struct.atoms.add(new Atom({ label: 'C', pp: new Vec2(x, 0) })),
  );
  const mixture = new SGroup('MIX');
  mixture.atoms = [...atomIds];
  const mixtureId = struct.sgroups.add(mixture);
  const component = new SGroup('COM');
  component.atoms = [...atomIds];
  const componentId = struct.sgroups.add(component);
  atomIds.forEach((atomId) => {
    struct.atomAddToSGroup(mixtureId, atomId);
    struct.atomAddToSGroup(componentId, atomId);
  });
  registerInForest(struct);
  const render = new Render(document.createElement('div'), renderOptions);
  const restruct = new ReStruct(struct, render);
  render.ctab = restruct;
  return { mixture, component, restruct, struct };
}

function sameAtomKetFixture(order: readonly ('MIX' | 'COM')[]) {
  const ket = twoCarbonKet({
    molecule: {
      sgroups: order.map((type) =>
        type === 'COM'
          ? { type, atoms: [0, 1], compno: 1 }
          : { type, atoms: [0, 1] },
      ),
    },
  });
  const struct = new KetSerializer().deserializeMicromolecules(ket);
  const sgroups = [...struct.sgroups.values()];
  const mixture = sgroups.find((sgroup) => sgroup.type === 'MIX');
  const component = sgroups.find((sgroup) => sgroup.type === 'COM');
  if (!mixture || !component) throw new Error('fixture lost an S-group');
  const render = new Render(document.createElement('div'), renderOptions);
  const restruct = new ReStruct(struct, render);
  render.ctab = restruct;
  return { mixture, component, restruct, struct };
}

function nestedSGroupFixture() {
  const struct = new Struct();
  const atomIds = [0, 4].map((x) =>
    struct.atoms.add(new Atom({ label: 'C', pp: new Vec2(x, 0) })),
  );

  const mixture = new SGroup('MIX');
  mixture.atoms = [...atomIds];
  const mixtureId = struct.sgroups.add(mixture);

  const components = atomIds.map((atomId, index) => {
    const component = new SGroup('COM');
    component.atoms = [atomId];
    component.data.compno = index + 1;
    const componentId = struct.sgroups.add(component);
    struct.atomAddToSGroup(componentId, atomId);
    return component;
  });
  atomIds.forEach((atomId) => struct.atomAddToSGroup(mixtureId, atomId));
  registerInForest(struct);

  const render = new Render(document.createElement('div'), renderOptions);
  const restruct = new ReStruct(struct, render);
  render.ctab = restruct;

  return { mixture, components, restruct, struct };
}

function singleSGroupFixture(type: 'MIX' | 'COM') {
  const struct = new Struct();
  const atomIds = [0, 4].map((x) =>
    struct.atoms.add(new Atom({ label: 'C', pp: new Vec2(x, 0) })),
  );
  const mixture = new SGroup(type);
  mixture.atoms = atomIds;
  const mixtureId = struct.sgroups.add(mixture);
  atomIds.forEach((atomId) => struct.atomAddToSGroup(mixtureId, atomId));

  const render = new Render(document.createElement('div'), renderOptions);
  const restruct = new ReStruct(struct, render);
  render.ctab = restruct;

  return { mixture, restruct };
}

function mixtureWithUnlabelledSuperatomFixture() {
  const struct = new Struct();
  const atomIds = [0, 4].map((x) =>
    struct.atoms.add(new Atom({ label: 'C', pp: new Vec2(x, 0) })),
  );

  const mixture = new SGroup('MIX');
  mixture.atoms = atomIds;
  const mixtureId = struct.sgroups.add(mixture);
  atomIds.forEach((atomId) => struct.atomAddToSGroup(mixtureId, atomId));

  const superatom = new SGroup('SUP');
  superatom.atoms = [atomIds[0]];
  const superatomId = struct.sgroups.add(superatom);
  struct.atomAddToSGroup(superatomId, atomIds[0]);
  registerInForest(struct);

  const render = new Render(document.createElement('div'), renderOptions);
  const restruct = new ReStruct(struct, render);
  render.ctab = restruct;

  return { mixture, restruct };
}

describe('nested formulation S-group rendering', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('draws the mixture bracket outside both component brackets', () => {
    const { mixture, components, restruct } = nestedSGroupFixture();
    const bracketSpy = jest.spyOn(draw, 'bracket');

    components.forEach((component) => {
      new ReSGroup(component).draw(restruct, component);
    });
    new ReSGroup(mixture).draw(restruct, mixture);

    const componentBoxes = components.map((component) => component.bracketBox);
    expect(componentBoxes.every((box) => box !== null)).toBe(true);
    expect(mixture.bracketBox).not.toBeNull();
    expect(bracketSpy).toHaveBeenCalledTimes(6);
    expect(mixture.bracketBox?.p0.x).toBeLessThan(
      Math.min(...componentBoxes.map((box) => box?.p0.x ?? Infinity)),
    );
    expect(mixture.bracketBox?.p1.x).toBeGreaterThan(
      Math.max(...componentBoxes.map((box) => box?.p1.x ?? -Infinity)),
    );
  });

  it('draws the mixture bracket past the component index labels', () => {
    // Give each label text a 12 x 10 px box at its anchor point.
    jest.spyOn(SVGElement.prototype, 'getBBox').mockImplementation(function (
      this: SVGElement,
    ) {
      if (this.tagName !== 'text') {
        return { x: 0, y: 0, width: 0, height: 0 } as DOMRect;
      }
      const x = Number(this.getAttribute('x'));
      const y = Number(this.getAttribute('y'));
      return { x: x - 6, y: y - 5, width: 12, height: 10 } as DOMRect;
    });
    const { mixture, components, restruct } = nestedSGroupFixture();

    // ReStruct.showSGroups draws nested groups before the enclosing group.
    components.forEach((component) => {
      new ReSGroup(component).draw(restruct, component);
    });
    new ReSGroup(mixture).draw(restruct, mixture);

    const labelRightEdges = components.map((component) => {
      const labelBox = component.bracketLabelBox;
      const bracketBox = component.bracketBox;
      expect(labelBox).not.toBeNull();
      expect(labelBox?.p1.x).toBeGreaterThan(bracketBox?.p1.x ?? Infinity);
      return labelBox?.p1.x ?? Infinity;
    });
    // The mixture keeps its normal 0.2 padding past the last label.
    expect(mixture.bracketBox?.p1.x).toBeCloseTo(
      Math.max(...labelRightEdges) + 0.2,
    );
  });

  it.each(['MIX', 'COM'] as const)(
    'keeps the single-level %s bracket geometry unchanged',
    (type) => {
      const { mixture, restruct } = singleSGroupFixture(type);

      new ReSGroup(mixture).draw(restruct, mixture);

      expect(mixture.bracketBox?.p0.x).toBeCloseTo(-0.35);
      expect(mixture.bracketBox?.p0.y).toBeCloseTo(-0.55);
      expect(mixture.bracketBox?.p1.x).toBeCloseTo(4.35);
      expect(mixture.bracketBox?.p1.y).toBeCloseTo(0.55);
    },
  );

  it('ignores an unlabelled superatom when expanding a mixture bracket', () => {
    const { mixture, restruct } = mixtureWithUnlabelledSuperatomFixture();

    new ReSGroup(mixture).draw(restruct, mixture);

    expect(mixture.bracketBox?.p0.x).toBeCloseTo(-0.35);
    expect(mixture.bracketBox?.p1.x).toBeCloseTo(4.35);
  });

  it('spaces a mixture outside a component that covers the same atoms', () => {
    const { mixture, component, restruct } = mixtureWithOneComponentFixture();

    new ReSGroup(mixture).draw(restruct, mixture);
    new ReSGroup(component).draw(restruct, component);

    expect(mixture.bracketBox?.p0.x).toBeLessThan(
      component.bracketBox?.p0.x ?? -Infinity,
    );
  });

  it.each([
    ['MIX', 'COM'],
    ['COM', 'MIX'],
  ] as const)(
    'draws the mixture outside a same-atom component when KET lists %s first',
    (...order) => {
      const { mixture, component, restruct } = sameAtomKetFixture(order);

      new ReSGroup(component).draw(restruct, component);
      new ReSGroup(mixture).draw(restruct, mixture);

      expect(mixture.bracketBox?.p0.x).toBeLessThan(
        component.bracketBox?.p0.x ?? -Infinity,
      );
      expect(component.bracketBox?.p0.x).toBeCloseTo(-0.35);
    },
  );

  it.each([
    ['MIX', 'COM'],
    ['COM', 'MIX'],
  ] as const)(
    'nests a same-atom component under the mixture when KET lists %s first',
    (...order) => {
      const { mixture, component, struct } = sameAtomKetFixture(order);

      expect(struct.sGroupForest.parent.get(component.id)).toBe(mixture.id);
      expect(struct.sGroupForest.parent.get(mixture.id)).toBe(-1);
    },
  );

  it('keeps nesting out of the molfile bracket box', () => {
    const { mixture, struct, restruct } = nestedSGroupFixture();

    SGroup.bracketPos(mixture, struct, restruct, restruct.render);

    expect(mixture.bracketBox?.p0.x).toBeCloseTo(-0.35);
    expect(mixture.bracketBox?.p1.x).toBeCloseTo(4.35);
  });
});
