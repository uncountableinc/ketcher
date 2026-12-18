import { Atom, Bond, BondDisplay, Struct, Vec2 } from 'domain/entities';
import type { KetBondNode } from '../types';
import { bondToStruct } from '../fromKet/atomBondToStruct';
import { moleculeToKet } from '../toKet/moleculeToKet';
import { isValidKet } from '../validate';

function createBondStruct(
  type = Bond.PATTERN.TYPE.SINGLE,
  display?: BondDisplay,
  stereo = Bond.PATTERN.STEREO.NONE,
) {
  const struct = new Struct();
  const begin = struct.atoms.add(new Atom({ label: 'C', pp: new Vec2(0, 0) }));
  const end = struct.atoms.add(new Atom({ label: 'C', pp: new Vec2(1, 0) }));
  struct.bonds.add(new Bond({ begin, end, type, display, stereo }));
  return struct;
}

function createKetFile(bond: KetBondNode) {
  return {
    root: { nodes: [{ $ref: 'mol0' }] },
    mol0: {
      type: 'molecule' as const,
      atoms: [
        { label: 'C', location: [0, 0, 0] as [number, number, number] },
        { label: 'C', location: [1, 0, 0] as [number, number, number] },
      ],
      bonds: [bond],
    },
  } as unknown as Parameters<typeof isValidKet>[0];
}

describe('KET bond display', () => {
  it('serializes and deserializes aromatic stereo metadata', () => {
    const source = createBondStruct(
      Bond.PATTERN.TYPE.AROMATIC,
      undefined,
      Bond.PATTERN.STEREO.UP,
    );
    const serialized = moleculeToKet(source);
    const bond = serialized.bonds?.[0];

    expect(bond).toMatchObject({
      type: Bond.PATTERN.TYPE.AROMATIC,
      stereo: Bond.PATTERN.STEREO.UP,
    });
    expect(bondToStruct(bond)).toMatchObject({
      type: Bond.PATTERN.TYPE.AROMATIC,
      stereo: Bond.PATTERN.STEREO.UP,
    });
  });

  it('serializes and deserializes bold display metadata', () => {
    const source = createBondStruct(Bond.PATTERN.TYPE.DOUBLE, BondDisplay.BOLD);
    const serialized = moleculeToKet(source);
    const bond = serialized.bonds?.[0];

    expect(bond).toMatchObject({
      type: Bond.PATTERN.TYPE.DOUBLE,
      display: BondDisplay.BOLD,
    });
    expect(bondToStruct(bond)).toMatchObject({ display: BondDisplay.BOLD });
  });

  it('does not add display to ordinary KET output', () => {
    const bond = moleculeToKet(createBondStruct()).bonds?.[0];

    expect(bond).not.toHaveProperty('display');
  });

  it.each([
    ['unsupported bond type', { type: Bond.PATTERN.TYPE.ANY }],
    [
      'stereo bond',
      { type: Bond.PATTERN.TYPE.SINGLE, stereo: Bond.PATTERN.STEREO.UP },
    ],
    [
      'unsupported display',
      { type: Bond.PATTERN.TYPE.SINGLE, display: 'wide' },
    ],
  ])('rejects bold display on %s', (_, changes) => {
    const bond = {
      atoms: [0, 1] as [number, number],
      display: BondDisplay.BOLD,
      ...changes,
    } as KetBondNode;

    expect(isValidKet(createKetFile(bond))).toBe(false);
  });

  it('accepts bold display on a normal bond without stereo', () => {
    const bond: KetBondNode = {
      atoms: [0, 1],
      type: Bond.PATTERN.TYPE.AROMATIC,
      display: BondDisplay.BOLD,
    };

    expect(isValidKet(createKetFile(bond))).toBe(true);
  });

  it('rejects an invalid bold display during serialization', () => {
    expect(() =>
      moleculeToKet(createBondStruct(Bond.PATTERN.TYPE.ANY, BondDisplay.BOLD)),
    ).toThrow(
      'Bold bond display requires a single, double, triple, or aromatic bond without stereo',
    );
  });
});
