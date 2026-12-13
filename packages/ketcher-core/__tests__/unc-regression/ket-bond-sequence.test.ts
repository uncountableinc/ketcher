import { Bond, type Struct } from 'domain/entities';
import { KetSerializer } from 'domain/serializers';
import { getKetBondSequence } from 'domain/serializers/ket/toKet/bondSequence';

/*
 * The crossing renderer breaks ties between crossing bonds by KET order, the
 * order in which the KET serializer writes bonds. getKetBondSequence returns
 * the original bond ids in that order, so the editor and a saved file agree.
 */

type KetAtom = { location: number[] };
type KetMolecule = {
  atoms: KetAtom[];
  bonds?: { atoms: number[] }[];
};
type KetConnection = { endpoint1: { moleculeId: string; atomId: string } };

function locationKey(location: number[]) {
  return `${location[0].toFixed(3)},${location[1].toFixed(3)}`;
}

function pairKey(first: string, second: string) {
  return [first, second].sort().join('|');
}

function serializedBondKeys(struct: Struct) {
  const ket = JSON.parse(new KetSerializer().serialize(struct));
  const keys: string[] = [];
  ket.root.nodes.forEach((node: { $ref?: string }) => {
    if (!node.$ref) return;
    const molecule: KetMolecule = ket[node.$ref];
    molecule.bonds?.forEach((bond) => {
      keys.push(
        pairKey(
          locationKey(molecule.atoms[bond.atoms[0]].location),
          locationKey(molecule.atoms[bond.atoms[1]].location),
        ),
      );
    });
  });
  ket.root.connections?.forEach((connection: KetConnection) => {
    const molecule: KetMolecule = ket[connection.endpoint1.moleculeId];
    const atom = molecule.atoms[Number(connection.endpoint1.atomId)];
    keys.push(`haptic:${locationKey(atom.location)}`);
  });
  return keys;
}

function sequenceBondKeys(struct: Struct) {
  return getKetBondSequence(struct).map((bondId) => {
    const bond = struct.bonds.get(bondId) as Bond;
    if (bond.type === Bond.PATTERN.TYPE.HAPTIC) {
      const metalId = struct.attachmentGroups.has(bond.begin)
        ? bond.end
        : bond.begin;
      const metal = struct.atoms.get(metalId);
      return `haptic:${locationKey([metal?.pp.x ?? 0, -(metal?.pp.y ?? 0)])}`;
    }
    const begin = struct.atoms.get(bond.begin);
    const end = struct.atoms.get(bond.end);
    return pairKey(
      locationKey([begin?.pp.x ?? 0, -(begin?.pp.y ?? 0)]),
      locationKey([end?.pp.x ?? 0, -(end?.pp.y ?? 0)]),
    );
  });
}

function load(ket: Record<string, unknown>) {
  return new KetSerializer().deserializeMicromolecules(JSON.stringify(ket));
}

function chain(startX: number, y: number, length: number) {
  return {
    type: 'molecule',
    atoms: Array.from({ length }, (_value, index) => ({
      label: 'C',
      location: [startX + index, y, 0],
    })),
    bonds: Array.from({ length: length - 1 }, (_value, index) => ({
      type: 1,
      atoms: [index, index + 1],
    })),
  };
}

const severalFragmentsKet = {
  root: {
    nodes: [{ $ref: 'mol0' }, { $ref: 'mol1' }, { $ref: 'mol2' }],
    connections: [],
    templates: [],
  },
  mol0: chain(0, 0, 3),
  mol1: chain(0, 2, 4),
  mol2: chain(0, 4, 2),
};

const sGroupFirstKet = {
  root: {
    nodes: [{ $ref: 'mol0' }, { $ref: 'mol1' }],
    connections: [],
    templates: [],
  },
  mol0: {
    ...chain(0, 0, 3),
    sgroups: [{ type: 'GEN', atoms: [0, 1, 2] }],
  },
  mol1: chain(0, 2, 3),
};

const ferroceneKet = {
  root: {
    nodes: [{ $ref: 'mol0' }, { $ref: 'mol1' }, { $ref: 'mol2' }],
    connections: [
      {
        type: 'haptic',
        endpoint1: { atomId: '0', moleculeId: 'mol1' },
        endpoint2: { attachmentGroupId: '0', moleculeId: 'mol0' },
      },
      {
        type: 'haptic',
        endpoint1: { atomId: '0', moleculeId: 'mol1' },
        endpoint2: { attachmentGroupId: '0', moleculeId: 'mol2' },
      },
    ],
    templates: [],
  },
  mol0: {
    type: 'molecule',
    atoms: [
      { label: 'C', location: [0, 2, 0] },
      { label: 'C', location: [1, 2.5, 0] },
      { label: 'C', location: [2, 2, 0] },
      { label: 'C', location: [1.5, 1.5, 0] },
      { label: 'C', location: [0.5, 1.5, 0] },
    ],
    bonds: [
      { type: 1, atoms: [0, 1] },
      { type: 1, atoms: [1, 2] },
      { type: 1, atoms: [2, 3] },
      { type: 1, atoms: [3, 4] },
      { type: 1, atoms: [4, 0] },
    ],
    attachmentGroups: [{ id: '0', atoms: [0, 1, 2, 3, 4] }],
  },
  mol1: {
    type: 'molecule',
    atoms: [{ label: 'Fe', location: [1, 0, 0] }],
    bonds: [],
  },
  mol2: {
    type: 'molecule',
    atoms: [
      { label: 'C', location: [0, -2, 0] },
      { label: 'C', location: [1, -2.5, 0] },
      { label: 'C', location: [2, -2, 0] },
      { label: 'C', location: [1.5, -1.5, 0] },
      { label: 'C', location: [0.5, -1.5, 0] },
    ],
    bonds: [
      { type: 1, atoms: [0, 1] },
      { type: 1, atoms: [1, 2] },
      { type: 1, atoms: [2, 3] },
      { type: 1, atoms: [3, 4] },
      { type: 1, atoms: [4, 0] },
    ],
    attachmentGroups: [{ id: '0', atoms: [0, 1, 2, 3, 4] }],
  },
};

describe('KET bond sequence', () => {
  it('lists every bond once', () => {
    const struct = load(ferroceneKet);
    const sequence = getKetBondSequence(struct);

    expect([...sequence].sort((a, b) => a - b)).toEqual(
      [...struct.bonds.keys()].sort((a, b) => a - b),
    );
  });

  it('matches the serializer for several fragments', () => {
    const struct = load(severalFragmentsKet);

    expect(sequenceBondKeys(struct)).toEqual(serializedBondKeys(struct));
  });

  it('writes a molecule with an S-group after the other molecules', () => {
    const struct = load(sGroupFirstKet);
    const sequence = getKetBondSequence(struct);
    const sGroupAtoms = new Set(struct.sgroups.get(0)?.atoms);

    expect(sGroupAtoms.has(struct.bonds.get(sequence[0])?.begin ?? -1)).toBe(
      false,
    );
    expect(sequenceBondKeys(struct)).toEqual(serializedBondKeys(struct));
  });

  it('follows the bond insertion order after a delete and undo', () => {
    const struct = load(severalFragmentsKet);
    const firstBondId = [...struct.bonds.keys()][0];
    const firstBond = struct.bonds.get(firstBondId) as Bond;
    struct.bonds.delete(firstBondId);
    struct.bonds.set(firstBondId, firstBond);

    expect(getKetBondSequence(struct)[0]).not.toBe(firstBondId);
    expect(sequenceBondKeys(struct)).toEqual(serializedBondKeys(struct));
  });

  it('puts haptic bonds after the molecule bonds in connection order', () => {
    const struct = load(ferroceneKet);
    const sequence = getKetBondSequence(struct);
    const types = sequence.map((bondId) => struct.bonds.get(bondId)?.type);

    expect(types.slice(-2)).toEqual([
      Bond.PATTERN.TYPE.HAPTIC,
      Bond.PATTERN.TYPE.HAPTIC,
    ]);
    expect(sequenceBondKeys(struct)).toEqual(serializedBondKeys(struct));
  });
});
