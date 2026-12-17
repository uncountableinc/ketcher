import { ReStruct, Render } from 'application/render';
import type { RenderOptions } from 'application/render/render.types';
import { Atom, Bond, Struct, Vec2 } from 'domain/entities';

/*
 * Shared builders for the regression tests that render a Struct in jsdom.
 *
 * Local to this directory for the reason fixtures.ts gives: the suite must run
 * on a vanilla upstream checkout.
 */

type SvgSvgElementWithRaphaelMethods = SVGSVGElement & {
  createSVGMatrix: () => DOMMatrix;
  createSVGPoint: () => DOMPoint;
};

const renderOptions = {
  microModeScale: 20,
  width: 100,
  height: 100,
} as RenderOptions;

// jsdom has no SVG geometry, which Raphael needs to draw.
export function mockSvgGeometry() {
  const svgSvgElement = globalThis.SVGSVGElement
    .prototype as unknown as SvgSvgElementWithRaphaelMethods;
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
  // An empty box, so no atom label clips a bond end in these tests.
  globalThis.SVGElement.prototype.getBBox = () =>
    ({ x: 0, y: 0, width: 0, height: 0 }) as DOMRect;
}

export function addAtom(struct: Struct, x: number, y: number, label = 'C') {
  return struct.atoms.add(new Atom({ label, pp: new Vec2(x, y) }));
}

export function addBond(
  struct: Struct,
  begin: number,
  end: number,
  attrs: Partial<Bond> = {},
): number {
  const bond = new Bond({
    begin,
    end,
    type: Bond.PATTERN.TYPE.SINGLE,
    ...attrs,
  });
  const bondId = struct.bonds.add(bond);
  struct.bondInitHalfBonds(bondId, bond);
  return bondId;
}

export function renderStruct(struct: Struct): ReStruct {
  struct.initNeighbors();
  struct.setImplicitHydrogen();
  struct.markFragments();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const restruct = new ReStruct(struct, new Render(container, renderOptions));
  restruct.update(true);
  return restruct;
}
