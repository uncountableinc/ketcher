import { Vec2 } from 'domain/entities/vec2';
import { toFixed } from 'utilities';

const AXIS_RATIO_THRESHOLD = 0.95;

export type RingMarkerEllipse = {
  radiusX: number;
  radiusY: number;
  rotation: number;
};

export type RingMarkerGeometry = {
  centre: Vec2;
  radius: number;
  ellipse: RingMarkerEllipse | null;
};

export function getRingMarkerGeometry(
  positions: Vec2[],
  markerScale: number,
): RingMarkerGeometry {
  if (positions.length === 0) {
    return { centre: new Vec2(), radius: 0, ellipse: null };
  }

  let centre = new Vec2();
  for (const position of positions) {
    centre = centre.add(position);
  }
  centre = centre.scaled(1 / positions.length);

  let radius = -1;
  let covarianceXX = 0;
  let covarianceXY = 0;
  let covarianceYY = 0;
  for (const position of positions) {
    const offset = Vec2.diff(position, centre);
    covarianceXX += offset.x * offset.x;
    covarianceXY += offset.x * offset.y;
    covarianceYY += offset.y * offset.y;
  }
  covarianceXX /= positions.length;
  covarianceXY /= positions.length;
  covarianceYY /= positions.length;

  const edgeMetrics = positions.map((beginPosition, index) => {
    const endPosition = positions[(index + 1) % positions.length];
    const normal = Vec2.diff(endPosition, beginPosition)
      .rotateSC(1, 0)
      .normalized();
    return {
      normal,
      distance: Vec2.dot(Vec2.diff(beginPosition, centre), normal),
    };
  });
  for (const edgeMetric of edgeMetrics) {
    radius =
      radius < 0 ? edgeMetric.distance : Math.min(radius, edgeMetric.distance);
  }

  const trace = covarianceXX + covarianceYY;
  const discriminant = Math.hypot(
    covarianceXX - covarianceYY,
    2 * covarianceXY,
  );
  const largestEigenvalue = (trace + discriminant) / 2;
  const smallestEigenvalue = (trace - discriminant) / 2;
  let ellipse: RingMarkerEllipse | null = null;

  if (
    largestEigenvalue > 0 &&
    Math.sqrt(smallestEigenvalue / largestEigenvalue) < AXIS_RATIO_THRESHOLD
  ) {
    let scale = Number.POSITIVE_INFINITY;
    for (const edgeMetric of edgeMetrics) {
      const { normal } = edgeMetric;
      const normalVariance =
        normal.x * normal.x * covarianceXX +
        2 * normal.x * normal.y * covarianceXY +
        normal.y * normal.y * covarianceYY;
      if (normalVariance <= 0) {
        scale = 0;
        break;
      }
      scale = Math.min(scale, edgeMetric.distance / Math.sqrt(normalVariance));
    }
    scale *= markerScale;
    if (scale > 0) {
      ellipse = {
        radiusX: scale * Math.sqrt(largestEigenvalue),
        radiusY: scale * Math.sqrt(smallestEigenvalue),
        rotation:
          0.5 * Math.atan2(2 * covarianceXY, covarianceXX - covarianceYY),
      };
    }
  }

  return {
    centre,
    radius: radius * markerScale,
    ellipse,
  };
}

// The path holds the rotation in its coordinates. A Raphael transform would
// not survive: translateAbs replaces the whole transform with a translation.
export function getRingMarkerEllipsePath(
  centre: Vec2,
  ellipse: RingMarkerEllipse,
): string {
  const { radiusX, radiusY, rotation } = ellipse;
  const majorAxisEnd = new Vec2(
    radiusX * Math.cos(rotation),
    radiusX * Math.sin(rotation),
  );
  const start = centre.add(majorAxisEnd);
  const end = centre.sub(majorAxisEnd);
  const arc = `A${toFixed(radiusX)},${toFixed(radiusY)},${toFixed(
    Vec2.radiansToDegrees(rotation),
  )},1,1,`;
  return (
    `M${toFixed(start.x)},${toFixed(start.y)}` +
    `${arc}${toFixed(end.x)},${toFixed(end.y)}` +
    `${arc}${toFixed(start.x)},${toFixed(start.y)}Z`
  );
}
