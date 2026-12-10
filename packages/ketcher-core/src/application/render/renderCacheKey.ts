import packageJson from '../../../package.json';
import { Atom } from 'domain/entities/atom';
import { Bond } from 'domain/entities/bond';
import { MonomerMicromolecule } from 'domain/entities/monomerMicromolecule';
import type { Pool } from 'domain/entities/pool';
import type { SGroup } from 'domain/entities/sgroup';
import type { Struct } from 'domain/entities/struct';
import type { Vec2 } from 'domain/entities/vec2';
import type { RenderOptions } from './render.types';

const CACHE_KEY_SCHEMA = '2';

export const RENDER_CACHE_VERSION = `v${CACHE_KEY_SCHEMA}|${packageJson.version}`;

function point(value: Vec2 | null | undefined) {
  return value ? [value.x, value.y, value.z] : null;
}

function poolEntries<T>(pool: Pool<T>, toKeyValue: (item: T) => unknown) {
  return Array.from(pool.entries(), ([id, item]) => [id, toKeyValue(item)]);
}

function sgroupKeyValue(sgroup: SGroup) {
  return {
    type: sgroup.type,
    atoms: sgroup.atoms,
    pp: point(sgroup.pp),
    data: Object.entries(sgroup.data)
      .filter(([, value]) => value === null || typeof value !== 'object')
      .sort(([left], [right]) => left.localeCompare(right)),
    attachmentPoints: sgroup
      .getAttachmentPoints()
      .map((attachmentPoint) => [
        attachmentPoint.atomId,
        attachmentPoint.leaveAtomId,
        attachmentPoint.attachmentId,
        attachmentPoint.attachmentPointNumber,
      ]),
    monomer:
      sgroup instanceof MonomerMicromolecule
        ? {
            expanded: sgroup.isExpanded(),
            caps: sgroup.monomer.monomerItem.props.MonomerCaps,
          }
        : null,
  };
}

export const STRUCT_KEY_FIELDS = {
  atoms: (struct: Struct) =>
    poolEntries(struct.atoms, (atom) => ({
      ...Atom.getAttrHash(atom),
      pp: point(atom.pp),
    })),
  attachmentGroups: (struct: Struct) =>
    poolEntries(struct.attachmentGroups, (attachmentGroup) => [
      attachmentGroup.atomIds,
      point(attachmentGroup.pp),
    ]),
  bonds: (struct: Struct) =>
    poolEntries(struct.bonds, (bond) => ({
      ...Bond.getAttrHash(bond),
      begin: bond.begin,
      end: bond.end,
    })),
  sgroups: (struct: Struct) => poolEntries(struct.sgroups, sgroupKeyValue),
  isReaction: (struct: Struct) => struct.isReaction,
  rxnArrows: (struct: Struct) =>
    poolEntries(struct.rxnArrows, (arrow) => [
      arrow.mode,
      arrow.pos.map(point),
      arrow.height,
    ]),
  rxnPluses: (struct: Struct) =>
    poolEntries(struct.rxnPluses, (plus) => point(plus.pp)),
  frags: (struct: Struct) =>
    poolEntries(struct.frags, (fragment) =>
      fragment
        ? [
            fragment.stereoAtoms,
            fragment.enhancedStereoFlag,
            point(fragment.stereoFlagPosition),
            fragment.properties,
          ]
        : null,
    ),
  rgroups: (struct: Struct) =>
    poolEntries(struct.rgroups, (rgroup) => [
      Array.from(rgroup.frags),
      rgroup.resth,
      rgroup.range,
      rgroup.ifthen,
      rgroup.index,
    ]),
  rgroupAttachmentPoints: (struct: Struct) =>
    poolEntries(struct.rgroupAttachmentPoints, (attachmentPoint) => [
      attachmentPoint.atomId,
      attachmentPoint.type,
    ]),
  simpleObjects: (struct: Struct) =>
    poolEntries(struct.simpleObjects, (simpleObject) => [
      simpleObject.mode,
      simpleObject.pos.map(point),
    ]),
  texts: (struct: Struct) =>
    poolEntries(struct.texts, (text) => [
      text.content,
      point(text.position),
      text.pos.map(point),
    ]),
  highlights: (struct: Struct) =>
    poolEntries(struct.highlights, (highlight) => [
      highlight.atoms,
      highlight.bonds,
      highlight.rgroupAttachmentPoints,
      highlight.color,
      highlight.outline,
    ]),
  images: (struct: Struct) =>
    poolEntries(struct.images, (image) => image.toKetNode()),
  multitailArrows: (struct: Struct) =>
    poolEntries(struct.multitailArrows, (multitailArrow) =>
      multitailArrow.toKetNode(),
    ),
};

function sortObjectKeys(_key: string, value: unknown) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value).sort(([left], [right]) => left.localeCompare(right)),
  );
}

function hash(serializedValue: string): string {
  let hashValue = 2166136261;

  for (let index = 0; index < serializedValue.length; index += 1) {
    hashValue ^= serializedValue.charCodeAt(index);
    hashValue = Math.imul(hashValue, 16777619);
  }

  return (hashValue >>> 0).toString(16).padStart(8, '0');
}

export function getRenderCacheKey(
  struct: Struct,
  cachePrefix: string,
  renderOptions: RenderOptions,
): string {
  const optionsHash = hash(JSON.stringify(renderOptions, sortObjectKeys));
  const structHash = hash(
    JSON.stringify(
      Object.entries(STRUCT_KEY_FIELDS).map(([field, toKeyValue]) => [
        field,
        toKeyValue(struct),
      ]),
    ),
  );
  const polymerMode = globalThis.isPolymerEditorTurnedOn ? '1' : '0';

  return `${RENDER_CACHE_VERSION}|${cachePrefix}|${polymerMode}|${optionsHash}|${structHash}`;
}
