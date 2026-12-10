import { BondCrossing, Struct } from 'domain/entities';
import { BondAttr } from 'application/editor/operations/bond/BondAttr';
import { KetSerializer } from 'domain/serializers';
import { isValidKet } from 'domain/serializers/ket/validate';

import { twoCarbonKet } from './fixtures';

function restructFor(struct: Struct) {
  return {
    molecule: struct,
    atoms: new Map(),
    bonds: new Map(),
    attachmentGroups: new Map(),
    getBondEndpoint: (id: number) => struct.getBondEndpoint(id),
  } as never;
}

describe('bond crossing values', () => {
  const serializer = new KetSerializer();

  it('round trips a manual crossing value through KET', () => {
    const struct = serializer.deserializeMicromolecules(
      twoCarbonKet({ bondProps: { crossing: BondCrossing.FRONT } }),
    );

    expect(struct.bonds.get(0)?.crossing).toBe(BondCrossing.FRONT);

    const serialized = JSON.parse(serializer.serializeMicromolecules(struct));
    expect(serialized.mol0.bonds[0].crossing).toBe(BondCrossing.FRONT);
  });

  it('omits the crossing value when it is automatic', () => {
    const struct = serializer.deserializeMicromolecules(twoCarbonKet());

    const serialized = JSON.parse(serializer.serializeMicromolecules(struct));
    expect(serialized.mol0.bonds[0]).not.toHaveProperty('crossing');
  });

  it('rejects unsupported crossing values and haptic crossing values', () => {
    const unsupportedCrossing = JSON.parse(
      twoCarbonKet({ bondProps: { crossing: 'side' } }),
    );
    const hapticCrossing = JSON.parse(
      twoCarbonKet({
        bondProps: {
          type: 11,
          crossing: BondCrossing.FRONT,
        },
      }),
    );

    expect(isValidKet(unsupportedCrossing)).toBe(false);
    expect(isValidKet(hapticCrossing)).toBe(false);
  });

  it('copies a crossing value with a bond and structure clone', () => {
    const struct = serializer.deserializeMicromolecules(
      twoCarbonKet({ bondProps: { crossing: BondCrossing.BACK } }),
    );

    expect(struct.bonds.get(0)?.clone().crossing).toBe(BondCrossing.BACK);
    expect(struct.clone().bonds.get(0)?.crossing).toBe(BondCrossing.BACK);
  });

  it('supports undo and redo for a crossing attribute operation', () => {
    const struct = serializer.deserializeMicromolecules(twoCarbonKet());
    const restruct = restructFor(struct);
    const operation = new BondAttr(0, 'crossing', BondCrossing.FRONT, false);

    const undo = operation.perform(restruct);
    expect(struct.bonds.get(0)?.crossing).toBe(BondCrossing.FRONT);

    const redo = undo.perform(restruct);
    expect(struct.bonds.get(0)?.crossing).toBeNull();

    redo.perform(restruct);
    expect(struct.bonds.get(0)?.crossing).toBe(BondCrossing.FRONT);
  });
});
