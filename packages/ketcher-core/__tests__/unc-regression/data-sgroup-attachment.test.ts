import { SGroup } from 'domain/entities';
import { KetSerializer } from 'domain/serializers';
import { moleculeToKet } from 'domain/serializers/ket/toKet/moleculeToKet';

import { twoCarbonKet } from './fixtures';

/*
 * Indigo reads and writes the attachment of a data S-group as `dataDetached`,
 * and omits the key for a detached group. Vanilla Ketcher knows only `display`,
 * so an attached label lost its atom in Indigo output, and an attached label
 * from Indigo loaded as detached.
 */

const DATA_SGROUP = {
  type: 'DAT',
  atoms: [0],
  context: 'Atom',
  fieldName: 'NOTE',
  fieldData: 'IV',
};

function loadDataSGroup(attachment: Record<string, unknown>) {
  const struct = new KetSerializer().deserializeMicromolecules(
    twoCarbonKet({
      molecule: { sgroups: [{ ...DATA_SGROUP, ...attachment }] },
    }),
  );
  const [sgroup] = struct.sgroups.values();
  expect(SGroup.isDataSGroup(sgroup)).toBe(true);
  return { sgroup, struct };
}

describe('data S-group attachment in KET', () => {
  it('writes dataDetached: false for an attached group', () => {
    const { sgroup, struct } = loadDataSGroup({});
    sgroup.data.attached = true;

    expect(moleculeToKet(struct).sgroups?.[0]).toMatchObject({
      dataDetached: false,
      display: true,
    });
  });

  it('writes no attachment key for a detached group', () => {
    const { struct } = loadDataSGroup({});
    const [ketSGroup] = moleculeToKet(struct).sgroups ?? [];

    expect(ketSGroup).not.toHaveProperty('dataDetached');
    expect(ketSGroup).not.toHaveProperty('display');
  });

  it.each([
    { attachment: { dataDetached: false }, attached: true },
    { attachment: { dataDetached: true, display: true }, attached: false },
    { attachment: { display: true }, attached: true },
    { attachment: {}, attached: false },
  ])('reads $attachment as attached: $attached', ({ attachment, attached }) => {
    expect(loadDataSGroup(attachment).sgroup.data.attached).toBe(attached);
  });
});
