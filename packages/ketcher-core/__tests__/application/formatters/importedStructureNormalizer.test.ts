import { ServerFormatter } from 'application/formatters/serverFormatter';
import { SupportedFormat } from 'application/formatters/structFormatter.types';
import {
  Atom,
  Bond,
  SimpleObject,
  SimpleObjectMode,
  Struct,
} from 'domain/entities';
import type { StructService } from 'domain/services';
import type { KetSerializer } from 'domain/serializers/ket/ketSerializer';

function createAromaticRingWithEllipses() {
  const struct = new Struct();
  const atomLocations = [
    { x: 1, y: 0 },
    { x: 0.5, y: Math.sqrt(3) / 2 },
    { x: -0.5, y: Math.sqrt(3) / 2 },
    { x: -1, y: 0 },
    { x: -0.5, y: -Math.sqrt(3) / 2 },
    { x: 0.5, y: -Math.sqrt(3) / 2 },
  ];

  atomLocations.forEach((pp) => struct.atoms.add(new Atom({ label: 'C', pp })));
  atomLocations.forEach((_, index) => {
    struct.bonds.add(
      new Bond({
        begin: index,
        end: (index + 1) % atomLocations.length,
        type: Bond.PATTERN.TYPE.AROMATIC,
      }),
    );
  });
  struct.simpleObjects.add(
    new SimpleObject({
      mode: SimpleObjectMode.ellipse,
      pos: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
    }),
  );
  struct.simpleObjects.add(
    new SimpleObject({
      mode: SimpleObjectMode.ellipse,
      pos: [
        { x: 10, y: 10 },
        { x: 11, y: 11 },
      ],
    }),
  );

  return struct;
}

describe('normalize imported structures', () => {
  it('removes an imported ellipse that matches an aromatic ring', async () => {
    const structService = {
      convert: jest.fn().mockResolvedValue({ struct: 'converted ket' }),
      layout: jest.fn(),
    } as unknown as StructService;
    const ketSerializer = {
      deserialize: jest.fn().mockReturnValue(createAromaticRingWithEllipses()),
    } as unknown as KetSerializer;
    const formatter = new ServerFormatter(
      structService,
      ketSerializer,
      SupportedFormat.cdxml,
    );

    const parsedStruct =
      await formatter.getStructureFromStringAsync('<CDXML />');

    expect(parsedStruct.simpleObjects.size).toBe(1);
    expect([...parsedStruct.simpleObjects][0].center()).toMatchObject({
      x: 10,
      y: 10,
    });
  });
});
