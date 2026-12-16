import { Bond, BondDisplay } from 'domain/entities/bond';
import type { HalfBond } from 'domain/entities/halfBond';
import { Vec2 } from 'domain/entities/vec2';

export const BOLD_BAR_HALF_WIDTH_FACTOR = 0.7;

export function isExplicitBoldBond(
  bond: Pick<Bond, 'type' | 'stereo' | 'customQuery' | 'display'>,
): boolean {
  return (
    bond.display === BondDisplay.BOLD &&
    bond.type !== Bond.PATTERN.TYPE.TRIPLE &&
    Bond.isBoldDisplayAllowed(bond)
  );
}

export function getBoldBarEndCorners(
  hb: Pick<HalfBond, 'p' | 'dir' | 'norm'>,
  neighbor: Pick<HalfBond, 'dir'> | undefined,
  bondSpace: number,
): [Vec2, Vec2] {
  if (!neighbor) {
    const halfWidth = BOLD_BAR_HALF_WIDTH_FACTOR * bondSpace;
    return [
      hb.p.addScaled(hb.norm, halfWidth),
      hb.p.addScaled(hb.norm, -halfWidth),
    ];
  }
  const cos = Vec2.dot(hb.dir, neighbor.dir);
  const sin = Vec2.cross(hb.dir, neighbor.dir);
  const cosHalf = Math.sqrt(0.5 * (1 - cos));
  const biss = neighbor.dir.rotateSC(
    (sin >= 0 ? -1 : 1) * cosHalf,
    Math.sqrt(0.5 * (1 + cos)),
  );

  const denomAdd = 0.3;
  const scale = 0.7;
  const a1 = hb.p.addScaled(biss, (scale * bondSpace) / (cosHalf + denomAdd));
  const a2 = hb.p.addScaled(
    biss.negated(),
    (scale * bondSpace) / (cosHalf + denomAdd),
  );
  return sin > 0 ? [a1, a2] : [a2, a1];
}
