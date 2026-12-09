import { Vec2 } from 'domain/entities/vec2';

import { getRingMarkerGeometry } from 'application/render/restruct/ringMarkerEllipse';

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
});
