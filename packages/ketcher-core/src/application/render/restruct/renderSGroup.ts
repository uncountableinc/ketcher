import { FunctionalGroup } from 'domain/entities/functionalGroup';
import type { SGroup } from 'domain/entities/sgroup';
import type { Struct } from 'domain/entities/struct';

/** Prefer the contracted group whose label represents this atom. */
export function getRenderSGroup(
  struct: Struct,
  atomId: number | undefined,
): SGroup | undefined {
  const atom = atomId === undefined ? undefined : struct.atoms.get(atomId);
  for (const id of atom?.sgs.values() ?? []) {
    const group = struct.sgroups.get(id);
    if (
      group &&
      FunctionalGroup.isContractedFunctionalGroup(
        group,
        struct.functionalGroups,
      )
    ) {
      return group;
    }
  }
  return struct.getGroupFromAtomId(atomId);
}
