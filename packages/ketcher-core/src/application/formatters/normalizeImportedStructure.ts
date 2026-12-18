import { SimpleObjectMode } from 'domain/entities/simpleObject';
import type { Struct } from 'domain/entities/struct';
import { Vec2 } from 'domain/entities/vec2';

const AROMATIC_RING_CENTER_TOLERANCE = 0.1;

function getAromaticRingCenters(struct: Struct): Vec2[] {
  struct.loops.clear();
  struct.prepareLoopStructure();

  return [...struct.loops.values()]
    .filter((loop) => loop.aromatic)
    .flatMap((loop) => {
      const atomIds = new Set<number>();
      loop.hbs.forEach((halfBondId) => {
        const halfBond = struct.halfBonds.get(halfBondId);
        if (halfBond) atomIds.add(halfBond.begin);
      });

      const atomPositions = [...atomIds]
        .map((atomId) => struct.atoms.get(atomId)?.pp)
        .filter((position): position is Vec2 => position !== undefined);

      if (atomPositions.length === 0) return [];

      const center = atomPositions
        .reduce((sum, position) => sum.add(position), new Vec2())
        .scaled(1 / atomPositions.length);
      return [center];
    });
}

export function normalizeImportedStructure(struct: Struct): Struct {
  const aromaticRingCenters = getAromaticRingCenters(struct);

  struct.simpleObjects.forEach((simpleObject, id) => {
    if (simpleObject.mode !== SimpleObjectMode.ellipse) return;

    const center = Vec2.centre(simpleObject.pos[0], simpleObject.pos[1]);
    if (
      aromaticRingCenters.some(
        (ringCenter) =>
          Vec2.dist(center, ringCenter) <= AROMATIC_RING_CENTER_TOLERANCE,
      )
    ) {
      struct.simpleObjects.delete(id);
    }
  });

  return struct;
}
