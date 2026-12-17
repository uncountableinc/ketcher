import { KetSerializer } from 'domain/serializers';
import { micromoleculeKet } from './fixtures';
import { mockSvgGeometry, renderStruct } from './renderFixtures';

function nestedGroup(outerFirst: boolean) {
  const outer = { type: 'MIX', atoms: [0, 1, 2] };
  const inner = {
    type: 'SUP',
    atoms: [1, 2],
    name: 'SO3',
    expanded: false,
    attachmentPoints: [{ attachmentAtom: 1, attachmentId: '1' }],
  };
  const struct = new KetSerializer().deserializeMicromolecules(
    micromoleculeKet({
      atoms: [
        { label: 'C', location: [0, 0, 0] },
        { label: 'S', location: [1, 0, 0] },
        { label: 'O', location: [2, 0, 0] },
      ],
      bonds: [
        { type: 1, atoms: [0, 1] },
        { type: 1, atoms: [1, 2] },
      ],
      sgroups: outerFirst ? [outer, inner] : [inner, outer],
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
});
