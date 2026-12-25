import { ReStruct, Render } from 'application/render';
import type { RenderOptions } from 'application/render/render.types';
import {
  getRingMarkerEllipsePath,
  getRingMarkerGeometry,
} from 'application/render/restruct/ringMarkerEllipse';
import { Atom, Bond, Struct } from 'domain/entities';
import { Vec2 } from 'domain/entities/vec2';

import { mockSvgGeometry } from './svgGeometryMock';

const MARKER_SCALE = 0.7;
const EXAMPLE_MAJOR_RADIUS = 14.666;
const EXAMPLE_MINOR_RADIUS = 5.794;

function makeRing(
  majorRadius: number,
  minorRadius: number,
  rotation = 0,
  sideCount = 6,
): Vec2[] {
  return Array.from({ length: sideCount }, (_, index) => {
    const angle = -(2 * Math.PI * index) / sideCount;
    return new Vec2(
      majorRadius * Math.cos(angle),
      minorRadius * Math.sin(angle),
    ).rotate(rotation);
  });
}

describe('aromatic ring marker ellipse', () => {
  it('keeps the existing circle geometry for regular rings', () => {
    for (const sideCount of [5, 6]) {
      const geometry = getRingMarkerGeometry(
        makeRing(10, 10, 0, sideCount),
        MARKER_SCALE,
      );

      expect(geometry.centre.x).toBeCloseTo(0);
      expect(geometry.centre.y).toBeCloseTo(0);
      expect(geometry.radius).toBeCloseTo(
        10 * Math.cos(Math.PI / sideCount) * MARKER_SCALE,
      );
      expect(geometry.ellipse).toBeNull();
    }
  });

  it('fits the marker inside a flattened ring', () => {
    const geometry = getRingMarkerGeometry(
      makeRing(EXAMPLE_MAJOR_RADIUS, EXAMPLE_MINOR_RADIUS),
      MARKER_SCALE,
    );
    const ellipse = geometry.ellipse;

    expect(ellipse).not.toBeNull();
    if (ellipse === null) return;
    expect(ellipse.radiusX).toBeCloseTo(8.89, 2);
    expect(ellipse.radiusY).toBeCloseTo(3.51, 2);
    expect(ellipse.radiusY).toBeCloseTo(ellipse.radiusX * 0.395, 2);
  });

  it('rotates the fitted marker with the ring', () => {
    const rotation = 0.5;
    const geometry = getRingMarkerGeometry(
      makeRing(EXAMPLE_MAJOR_RADIUS, EXAMPLE_MINOR_RADIUS, rotation),
      MARKER_SCALE,
    );

    expect(geometry.ellipse?.rotation).toBeCloseTo(rotation);
  });

  it('uses the circle at and above the axis-ratio threshold', () => {
    expect(
      getRingMarkerGeometry(makeRing(10, 9.5), MARKER_SCALE).ellipse,
    ).toBeNull();
    expect(
      getRingMarkerGeometry(makeRing(10, 9.4), MARKER_SCALE).ellipse,
    ).not.toBeNull();
  });

  it('fits each ring in a fused pair independently', () => {
    const firstRing = makeRing(EXAMPLE_MAJOR_RADIUS, EXAMPLE_MINOR_RADIUS);
    const secondRing = firstRing.map((position) =>
      position.add(new Vec2(30, 0)),
    );

    const firstGeometry = getRingMarkerGeometry(firstRing, MARKER_SCALE);
    const secondGeometry = getRingMarkerGeometry(secondRing, MARKER_SCALE);

    expect(firstGeometry.ellipse).not.toBeNull();
    expect(secondGeometry.ellipse).not.toBeNull();
    expect(secondGeometry.centre.x - firstGeometry.centre.x).toBeCloseTo(30);
    expect(secondGeometry.centre.y - firstGeometry.centre.y).toBeCloseTo(0);
  });

  it('puts the rotation of the marker in the path coordinates', () => {
    const rotation = 0.5;
    const path = getRingMarkerEllipsePath(new Vec2(10, 20), {
      radiusX: 4,
      radiusY: 2,
      rotation,
    });
    const numbers = (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

    expect(path).toMatch(/^M[^A]*A[^A]*A[^A]*Z$/);
    expect(numbers[0]).toBeCloseTo(10 + 4 * Math.cos(rotation));
    expect(numbers[1]).toBeCloseTo(20 + 4 * Math.sin(rotation));
    expect(numbers[4]).toBeCloseTo(Vec2.radiansToDegrees(rotation));
    expect(numbers[7]).toBeCloseTo(10 - 4 * Math.cos(rotation));
    expect(numbers[8]).toBeCloseTo(20 - 4 * Math.sin(rotation));
  });
});

describe('rendered aromatic ring marker', () => {
  beforeEach(mockSvgGeometry);

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('keeps the rotation of a tilted flattened ring', () => {
    const rotation = Math.PI / 6;
    const struct = new Struct();
    const ids = makeRing(1.2, 0.45, rotation, 5).map((position) =>
      struct.atoms.add(new Atom({ label: 'C', pp: position })),
    );
    ids.forEach((id, index) => {
      const bond = new Bond({
        begin: id,
        end: ids[(index + 1) % ids.length],
        type: Bond.PATTERN.TYPE.AROMATIC,
      });
      struct.bondInitHalfBonds(struct.bonds.add(bond), bond);
    });
    struct.initNeighbors();
    struct.setImplicitHydrogen();
    struct.markFragments();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const render = new Render(container, {
      microModeScale: 20,
      width: 100,
      height: 100,
      aromaticCircle: true,
    } as RenderOptions);

    new ReStruct(struct, render).update(true);

    const markerPaths = Array.from(container.querySelectorAll('path'))
      .map((path) => path.getAttribute('d') ?? '')
      .filter((d) => d.includes('A'));
    expect(container.querySelectorAll('ellipse')).toHaveLength(0);
    expect(markerPaths).toHaveLength(1);
    const arcRotation = Number(markerPaths[0].split('A')[1].split(',')[2]);
    expect(Math.abs(arcRotation)).toBeCloseTo(30, 0);
  });
});
