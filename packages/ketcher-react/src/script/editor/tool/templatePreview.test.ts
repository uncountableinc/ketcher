import { Atom, Bond, Render, ReStruct, Struct, Vec2 } from 'ketcher-core';
import type { RenderOptions } from 'ketcher-core';
import type Editor from '../Editor';
import { commitPreviewItems } from './template.helpers';
import TemplatePreview from './templatePreview';

type SvgSvgElementWithRaphaelMethods = SVGSVGElement & {
  createSVGMatrix: () => DOMMatrix;
  createSVGPoint: () => DOMPoint;
};

// jsdom has no SVG geometry, which Raphael needs to draw labels.
function mockSvgGeometry() {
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
  const svgElement = globalThis.SVGElement
    .prototype as unknown as SVGGraphicsElement;
  svgElement.getBBox = () => ({ x: 0, y: 0, width: 0, height: 0 }) as DOMRect;
}

// A ring of six labeled atoms, so each atom draws a label.
function addRing(struct: Struct, center: Vec2): number[] {
  const atomIds = Array.from({ length: 6 }, (_, index) => {
    const angle = (Math.PI / 3) * index;
    return struct.atoms.add(
      new Atom({
        label: 'N',
        pp: new Vec2(center.x + Math.cos(angle), center.y + Math.sin(angle)),
      }),
    );
  });
  atomIds.forEach((begin, index) => {
    const end = atomIds[(index + 1) % atomIds.length];
    const bond = new Bond({ begin, end, type: Bond.PATTERN.TYPE.SINGLE });
    struct.bondInitHalfBonds(struct.bonds.add(bond), bond);
  });
  return atomIds;
}

function renderStruct(struct: Struct) {
  struct.initNeighbors();
  struct.setImplicitHydrogen();
  struct.markFragments();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const render = new Render(container, {
    microModeScale: 40,
    width: 100,
    height: 100,
  } as RenderOptions);
  const restruct = new ReStruct(struct, render);
  render.ctab = restruct;
  render.update(true);
  return { render, restruct };
}

function captureRedrawnAtoms(restruct: ReStruct): () => number[] {
  const redrawnAtomIds: number[] = [];
  const restructWithShowAtoms = restruct as unknown as {
    showAtoms: () => void;
    atomsChanged: Map<number, number>;
  };
  const showAtoms = restructWithShowAtoms.showAtoms.bind(restruct);
  jest.spyOn(restructWithShowAtoms, 'showAtoms').mockImplementation(() => {
    restructWithShowAtoms.atomsChanged.forEach((_mark, atomId) =>
      redrawnAtomIds.push(atomId),
    );
    showAtoms();
  });
  return () => [...redrawnAtomIds].sort((a, b) => a - b);
}

beforeAll(() => {
  mockSvgGeometry();
});

describe('TemplatePreview floating preview', () => {
  it('redraws only the preview atoms when the preview shows', () => {
    const struct = new Struct();
    const canvasAtomIds = addRing(struct, new Vec2(0, 0));
    const { render, restruct } = renderStruct(struct);
    const template = { molecule: new Struct() };
    addRing(template.molecule, new Vec2(0, 0));
    template.molecule.initNeighbors();
    template.molecule.markFragments();
    const editor = {
      render,
      struct: () => restruct.molecule,
      findItem: () => null,
    } as unknown as Editor;
    const redrawnAtomIds = captureRedrawnAtoms(restruct);

    new TemplatePreview(editor, template, null).movePreview({
      clientX: 400,
      clientY: 400,
    } as PointerEvent);

    const previewAtomIds = [...struct.atoms.keys()].filter(
      (atomId) => !canvasAtomIds.includes(atomId),
    );
    expect(previewAtomIds).toHaveLength(6);
    expect(redrawnAtomIds()).toEqual(previewAtomIds);
    expect(restruct.visibleAtoms.size).toBe(12);
  });
});

describe('commitPreviewItems', () => {
  it('commits and redraws only the preview atoms and bonds', () => {
    const struct = new Struct();
    addRing(struct, new Vec2(0, 0));
    const previewAtomIds = addRing(struct, new Vec2(5, 0));
    previewAtomIds.forEach((atomId) => {
      const atom = struct.atoms.get(atomId);
      if (atom) atom.isPreview = true;
    });
    const previewBondIds = [...struct.bonds.entries()]
      .filter(([, bond]) => previewAtomIds.includes(bond.begin))
      .map(([bondId]) => bondId);
    previewBondIds.forEach((bondId) => {
      const bond = struct.bonds.get(bondId);
      if (bond) bond.isPreview = true;
    });
    const { render, restruct } = renderStruct(struct);
    const redrawnAtomIds = captureRedrawnAtoms(restruct);

    commitPreviewItems(restruct);
    render.update(false);

    expect(redrawnAtomIds()).toEqual(previewAtomIds);
    expect([...struct.atoms.values()].some((atom) => atom.isPreview)).toBe(
      false,
    );
    expect([...struct.bonds.values()].some((bond) => bond.isPreview)).toBe(
      false,
    );
  });
});
