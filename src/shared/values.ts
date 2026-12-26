export const identity = <T>(value: T): T => value;
export const isInteger = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value);
export const isPresent = (value: unknown): boolean => value != null;
export const stringify = (value: unknown): string => String(value ?? null);
export const replaceFirst = (text: string, search: string, replacement: string): string => {
  const index = text.indexOf(search);
  return index < 0 ? text : text.substring(0, index) + replacement + text.substring(index + search.length);
};
export const replaceAll = (text: string, search: string, replacement: string): string => search === '' ? replacement + text.split('').join(replacement) + (text ? replacement : '') : text.split(search).join(replacement);
export const trimText = (text: string): string => text.replace(/^[\s\u0085]+|[\s\u0085]+$/g, '');
export const compare = (left: number, right: number): number => left === right ? 0 : left < right ? -1 : 1;
export const randomIndex = (length: number): number => Math.floor(Math.random() * length);
export const argumentError = (message: string): Error => new TypeError(message);
export function raise(error: unknown): never { throw error; }
