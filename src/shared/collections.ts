
export function first<T>(items: readonly T[]): T {
  if (items.length === 0) throw new Error('No element');
  return items[0];
}
export function last<T>(items: readonly T[]): T {
  if (items.length === 0) throw new Error('No element');
  return items[items.length - 1];
}
export function asMap(value: unknown): Map<string, unknown> {
  return value instanceof Map ? new Map(value) : new Map();
}

export function decodeJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decodeJson);
  if (value !== null && typeof value === 'object') return new Map(Object.entries(value).map(([key, item]) => [key, decodeJson(item)]));
  return value;
}
export function encodeJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => item instanceof Map ? Object.fromEntries(item) : item instanceof Set ? [...item] : item);
}
export function setValue<K, V>(collection: Map<K, V> | V[], key: K, value: V): void {
  if (collection instanceof Map) collection.set(key, value);
  else {
    if (typeof key !== 'number' || !Number.isInteger(key) || key < 0 || key >= collection.length) throw new RangeError(`Invalid index: ${key}`);
    collection[key] = value;
  }
}
export function contains<T>(collection: Map<T, unknown> | Set<T> | readonly T[] | string, value: T): boolean {
  if (typeof collection === 'string') return collection.includes(String(value));
  if (Array.isArray(collection)) return collection.includes(value);
  return (collection as Map<T, unknown> | Set<T>).has(value);
}
export function* mapValues<T, U>(values: Iterable<T>, callback: (value: T) => U): IterableIterator<U> {
  for (const value of values) yield callback(value);
}
export function toInteropObject(value: unknown): unknown {
  if (value instanceof Map) return Object.fromEntries([...value].map(([key, item]) => [key, toInteropObject(item)]));
  if (Array.isArray(value)) return value.map(toInteropObject);
  return value;
}

