import packageJson from '../../../package.json';
import type { Struct } from 'domain/entities/struct';
import type { RenderOptions } from './render.types';

const CACHE_KEY_SCHEMA = '1';
const EXCLUDED_STRUCT_FIELDS = new Set([
  'name',
  'abbreviation',
  'nextArrowId',
  'halfBonds',
  'sGroupForest',
]);

function serialize(value: unknown, seen: WeakSet<object>): string {
  if (value === null) {
    return 'null';
  }

  switch (typeof value) {
    case 'undefined':
      return 'undefined';
    case 'boolean':
      return `boolean:${value}`;
    case 'number':
      if (Number.isNaN(value)) return 'number:NaN';
      if (value === Infinity) return 'number:Infinity';
      if (value === -Infinity) return 'number:-Infinity';
      if (Object.is(value, -0)) return 'number:-0';
      return `number:${value}`;
    case 'bigint':
      return `bigint:${value}`;
    case 'string':
      return `string:${JSON.stringify(value)}`;
    case 'symbol':
      return `symbol:${String(value)}`;
    case 'function':
      throw new Error('Cannot serialize a function into a render cache key');
    case 'object':
      return serializeObject(value, seen);
    default:
      throw new Error(
        'Cannot serialize an unsupported value into a render cache key',
      );
  }
}

function serializeObject(value: object, seen: WeakSet<object>): string {
  if (seen.has(value)) {
    throw new Error('Cannot serialize a cyclic value into a render cache key');
  }

  seen.add(value);
  let serialized: string;

  if (Array.isArray(value)) {
    serialized = `[${value.map((item) => serialize(item, seen)).join(',')}]`;
  } else if (value instanceof Map) {
    const entries = Array.from(value.entries())
      .map(([key, entryValue]) => ({
        key: serialize(key, seen),
        value: serialize(entryValue, seen),
      }))
      .sort((left, right) => {
        const keyOrder = left.key.localeCompare(right.key);
        return keyOrder === 0
          ? left.value.localeCompare(right.value)
          : keyOrder;
      });
    serialized = `map:[${entries
      .map((entry) => `${entry.key}:${entry.value}`)
      .join(',')}]`;
  } else if (value instanceof Set) {
    serialized = `set:[${Array.from(value, (item) => serialize(item, seen))
      .sort()
      .join(',')}]`;
  } else {
    serialized = `object:{${Object.keys(value)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${serialize(Reflect.get(value, key), seen)}`,
      )
      .join(',')}}`;
  }

  seen.delete(value);
  return serialized;
}

function hash(serializedValue: string): string {
  let hashValue = 2166136261;

  for (let index = 0; index < serializedValue.length; index += 1) {
    hashValue ^= serializedValue.charCodeAt(index);
    hashValue = Math.imul(hashValue, 16777619);
  }

  return (hashValue >>> 0).toString(16).padStart(8, '0');
}

function serializeStruct(struct: Struct): string {
  const seen = new WeakSet<object>();
  seen.add(struct);

  return Object.keys(struct)
    .filter((field) => !EXCLUDED_STRUCT_FIELDS.has(field))
    .sort()
    .map(
      (field) =>
        `${JSON.stringify(field)}:${serialize(Reflect.get(struct, field), seen)}`,
    )
    .join(',');
}

export function getRenderCacheKey(
  struct: Struct,
  cachePrefix: string,
  renderOptions: RenderOptions,
): string {
  const optionsHash = hash(serialize(renderOptions, new WeakSet()));
  const structHash = hash(serializeStruct(struct));
  const polymerMode = globalThis.isPolymerEditorTurnedOn ? '1' : '0';

  return `v${CACHE_KEY_SCHEMA}|${packageJson.version}|${cachePrefix}|${polymerMode}|${optionsHash}|${structHash}`;
}
