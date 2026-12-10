import { Bond, type Struct } from 'domain/entities';
import { prepareStructForHapticKetSerialization } from './hapticKet';
import { prepareStructForKet } from './prepare';

function invertMap(map: Map<number, number>) {
  const inverted = new Map<number, number>();
  map.forEach((value, key) => inverted.set(value, key));
  return inverted;
}

export function getKetBondSequence(struct: Struct): number[] {
  const { structForKet, originalToKetStructAtomIdMap } =
    prepareStructForHapticKetSerialization(struct);
  const ketStructToOriginalAtomId = invertMap(originalToKetStructAtomIdMap);
  const toOriginalAtomId = (ketStructAtomId: number) =>
    ketStructToOriginalAtomId.get(ketStructAtomId) ?? ketStructAtomId;

  const sequence: number[] = [];
  const sequenced = new Set<number>();
  const append = (bondId: number | null | undefined) => {
    if (bondId === null || bondId === undefined || sequenced.has(bondId)) {
      return;
    }
    sequenced.add(bondId);
    sequence.push(bondId);
  };

  prepareStructForKet(structForKet).forEach((node) => {
    if (!node.fragment || !node.sourceAtomIdMap) return;
    const nodeToKetStructAtomId = invertMap(node.sourceAtomIdMap);
    node.fragment.bonds.forEach((bond) => {
      const begin = nodeToKetStructAtomId.get(bond.begin);
      const end = nodeToKetStructAtomId.get(bond.end);
      if (begin === undefined || end === undefined) return;
      append(struct.findBondId(toOriginalAtomId(begin), toOriginalAtomId(end)));
    });
  });

  struct.bonds.forEach((bond, bondId) => {
    if (bond.type === Bond.PATTERN.TYPE.HAPTIC) append(bondId);
  });
  struct.bonds.forEach((_bond, bondId) => append(bondId));

  return sequence;
}
