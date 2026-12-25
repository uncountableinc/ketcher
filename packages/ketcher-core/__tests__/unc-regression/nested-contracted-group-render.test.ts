import { KetSerializer } from 'domain/serializers';
import { micromoleculeKet } from './fixtures';
import { mockSvgGeometry, renderStruct } from './renderFixtures';

function nestedGroup(
  outerFirst: boolean,
  outerType = 'MIX',
  label = 'SO3',
  expanded = false,
  secondGroup = false,
  offAxis = false,
) {
  const outer = {
    type: outerType,
    atoms: secondGroup ? [0, 1, 2, 3, 4] : [0, 1, 2],
  };
  const inner = {
    type: 'SUP',
    atoms: [1, 2],
    name: label,
    expanded,
    attachmentPoints: [{ attachmentAtom: 1, attachmentId: '1' }],
  };
  const struct = new KetSerializer().deserializeMicromolecules(
    micromoleculeKet({
      atoms: [
        { label: 'C', location: [0, 0, 0] },
        { label: 'S', location: [1, 0, 0] },
        { label: 'O', location: offAxis ? [1, 2, 0] : [2, 0, 0] },
        ...(secondGroup
          ? [
              { label: 'N', location: [-1, 0, 0] },
              { label: 'C', location: [-2, 0, 0] },
            ]
          : []),
      ],
      bonds: [
        { type: 1, atoms: [0, 1] },
        { type: 1, atoms: [1, 2] },
        ...(secondGroup
          ? [
              { type: 1, atoms: [0, 3] },
              { type: 1, atoms: [3, 4] },
            ]
          : []),
      ],
      sgroups: [
        ...(outerFirst ? [outer, inner] : [inner, outer]),
        ...(secondGroup
          ? [
              {
                type: 'SUP',
                atoms: [3, 4],
                name: 'NMe3+',
                expanded: false,
                attachmentPoints: [{ attachmentAtom: 3, attachmentId: '1' }],
              },
            ]
          : []),
      ],
    }),
  );
  struct.bindSGroupsToFunctionalGroups();
  struct.bonds.forEach((bond, id) => struct.bondInitHalfBonds(id, bond));
  return struct;
}

function phenylGroup(order: 'mixture first' | 'ring first' | 'no mixture') {
  const ring = [1, 2, 3, 4, 5, 6];
  const ringAtoms = ring.map((_, index) => {
    const angle = Math.PI - (index * Math.PI) / 3;
    return { label: 'C', location: [2 + Math.cos(angle), Math.sin(angle), 0] };
  });
  const ringGroup = {
    type: 'SUP',
    atoms: ring,
    name: 'Ph',
    expanded: false,
    attachmentPoints: [{ attachmentAtom: 1, attachmentId: '1' }],
  };
  const mixture = { type: 'MIX', atoms: [0, ...ring, 7] };
  const sgroups = {
    'mixture first': [mixture, ringGroup],
    'ring first': [ringGroup, mixture],
    'no mixture': [ringGroup],
  }[order];
  const struct = new KetSerializer().deserializeMicromolecules(
    micromoleculeKet({
      atoms: [
        { label: 'C', location: [0, 0, 0] },
        ...ringAtoms,
        { label: 'Na', location: [5, 0, 0], charge: 1 },
      ],
      bonds: [
        { type: 1, atoms: [0, 1] },
        ...ring.map((atom, index) => ({
          type: 4,
          atoms: [atom, ring[(index + 1) % ring.length]],
        })),
      ],
      sgroups,
    }),
  );
  struct.bindSGroupsToFunctionalGroups();
  struct.bonds.forEach((bond, id) => struct.bondInitHalfBonds(id, bond));
  return struct;
}

describe('contracted group inside a mixture', () => {
  beforeEach(mockSvgGeometry);
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it.each([true, false])(
    'draws the label with outer group first: %s',
    (outerFirst) => {
      const struct = nestedGroup(outerFirst);
      renderStruct(struct);

      expect(
        document.querySelector(
          '[data-testid="s-group-label"][data-label-text="SO3"]',
        ),
      ).not.toBeNull();
    },
  );

  it.each(['MIX', 'GEN', 'SRU'])(
    'draws a contracted group inside %s',
    (outerType) => {
      renderStruct(nestedGroup(true, outerType));
      expect(document.querySelector('[data-label-text="SO3"]')).not.toBeNull();
    },
  );

  it.each(['SO3-', 'CO2-', 'PO3 2-', 'NMe3+'])(
    'draws the contracted label %s',
    (label) => {
      renderStruct(nestedGroup(true, 'MIX', label));
      expect(
        document
          .querySelector('[data-label-text]')
          ?.getAttribute('data-label-text'),
      ).toBe(label);
    },
  );

  it('keeps the bond endpoint at the contracted group centre', () => {
    const struct = nestedGroup(true);
    const rendered = renderStruct(struct);
    const bond = rendered.bonds.get(0);
    const group = Array.from(struct.sgroups.values()).find(
      (item) => item.type === 'SUP',
    );
    if (!bond?.centerline || !group) throw new Error('missing bond or group');
    const center = group.getContractedPosition(struct).position;
    expect(bond.centerline[1].x).toBeCloseTo(
      center.x * rendered.render.options.microModeScale,
    );
    expect(bond.centerline[1].y).toBeCloseTo(
      -center.y * rendered.render.options.microModeScale,
    );
    expect(rendered.visibleAtoms.has(1)).toBe(true);
    expect(rendered.visibleAtoms.has(2)).toBe(false);
  });

  it('shows the atoms when the group is expanded', () => {
    const rendered = renderStruct(nestedGroup(true, 'MIX', 'SO3', true));
    expect(document.querySelector('[data-label-text="SO3"]')).toBeNull();
    expect(rendered.visibleAtoms.has(1)).toBe(true);
    expect(rendered.visibleAtoms.has(2)).toBe(true);
  });

  it.each([true, false])(
    'directs the bond toward an off-axis label, outer first: %s',
    (outerFirst) => {
      const struct = nestedGroup(outerFirst, 'MIX', 'SO3', false, false, true);
      renderStruct(struct);
      const bond = struct.bonds.get(0);
      if (bond?.hb1 === undefined) throw new Error('missing half bond');
      const direction = struct.halfBonds.get(bond.hb1)?.dir;
      expect(direction?.x).toBeCloseTo(Math.SQRT1_2);
      expect(direction?.y).toBeCloseTo(-Math.SQRT1_2);
    },
  );

  it('draws two contracted groups inside one mixture', () => {
    renderStruct(nestedGroup(true, 'MIX', 'SO3', false, true));
    const labels = Array.from(
      document.querySelectorAll('[data-testid="s-group-label"]'),
    ).map((element) => element.getAttribute('data-label-text'));
    expect(labels).toEqual(expect.arrayContaining(['SO3', 'NMe3+']));
    expect(labels).toHaveLength(2);
  });
  it.each(['mixture first', 'ring first', 'no mixture'] as const)(
    'hides the aromatic marker of a contracted ring, %s',
    (order) => {
      const rendered = renderStruct(phenylGroup(order));
      const markerPaths = Array.from(rendered.reloops.values()).flatMap(
        (reloop) => reloop.visel.paths,
      );
      expect(document.querySelector('[data-label-text="Ph"]')).not.toBeNull();
      expect(markerPaths).toHaveLength(0);
    },
  );
});
