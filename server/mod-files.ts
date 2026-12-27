import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ModInfo } from '../src/domain/mod-content.ts';
import { checkValue, unknown } from './mods/check.ts';
import { manifestSchema } from './mods/schema.ts';

/** A mod on disk. */
export interface ModFiles extends Omit<ModInfo, 'settings' | 'chosenBy'> {
  directory: string;
  onlyInOwnModes: boolean;
  /** Values of its settings from `mods/settings.json`. */
  settings?: Record<string, unknown>;
}

type Manifest = Partial<Pick<ModInfo, 'name' | 'description' | 'category' | 'requires'>> & { listed?: boolean; onlyInOwnModes?: boolean };

export const readJson = (path: string): any => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`${path}: ${error instanceof Error ? error.message : error}`);
  }
};

/** Adds the file to the message of an error. */
export function inFile<Value>(path: string, run: () => Value): Value {
  try {
    return run();
  } catch (error) {
    throw new Error(`${path}: ${error instanceof Error ? error.message : error}`, { cause: error });
  }
}

/** What the folder of a mod can hold. More TypeScript files are fine, because `server.ts` and `client.tsx` can import them. */
const knownFiles = ['mod.json', 'data.json', 'server.ts', 'client.tsx', 'client.ts', 'style.css', 'i18n', 'public'];

function readManifest(folder: string, id: string): Manifest {
  if (!readdirSync(folder).includes('mod.json')) throw new Error(`mods/${id}: has no mod.json. It can be {}`);
  const manifest = readJson(join(folder, 'mod.json'));
  inFile(`mods/${id}/mod.json`, () => checkValue(manifestSchema, manifest));
  return manifest;
}

/** Finds files that would be ignored, because nobody puts them there for that. */
function checkFiles({ directory, id }: ModFiles): void {
  const files = readdirSync(directory);
  const typo = files.find((file) => /\.(json|css)$/i.test(file) && !knownFiles.includes(file));
  if (typo) throw new Error(`mods/${id}/${typo}: ${unknown('file', typo, knownFiles)}`);
  if (!files.some((file) => file !== 'mod.json' && knownFiles.includes(file))) {
    throw new Error(`mods/${id}: has nothing besides mod.json. Possible: ${knownFiles.slice(1).join(', ')}`);
  }
}

/** The mods in here are on by default. Only whoever runs the server decides that, by where they put a mod. */
const defaultFolder = '_default';

/** The folders in a directory, also linked ones. Those that start with a dot are for tools like Git. */
const foldersIn = (directory: string): string[] => existsSync(directory)
  ? readdirSync(directory).filter((name) => !name.startsWith('.') && statSync(join(directory, name), { throwIfNoEntry: false })?.isDirectory()) : [];

/**
 * The mods to load, each after the ones it requires. `MODS=a,b` picks them, and `MODS=` picks none.
 * Without it, every folder counts.
 */
export function findMods(directory = fileURLToPath(new URL('../mods', import.meta.url)), selection = process.env.MODS): ModFiles[] {
  const defaults = foldersIn(join(directory, defaultFolder));
  const others = foldersIn(directory).filter((id) => id !== defaultFolder && !defaults.includes(id));
  const folder = (id: string) => join(directory, defaults.includes(id) ? defaultFolder : '', id);
  const manifests = new Map<string, Manifest>();
  const manifest = (id: string) => manifests.get(id) ?? manifests.set(id, readManifest(folder(id), id)).get(id)!;
  const wanted = selection?.split(',').map((id) => id.trim()).filter(Boolean)
    ?? [...defaults, ...others].sort();
  const settingsFile = join(directory, 'settings.json');
  const settings: Record<string, Record<string, unknown>> = existsSync(settingsFile) ? readJson(settingsFile) : {};
  const stranger = Object.keys(settings).find((id) => !defaults.includes(id) && !others.includes(id));
  if (stranger) throw new Error(`mods/settings.json: ${unknown('mod', stranger, [...defaults, ...others])}`);
  const found = new Map<string, ModFiles>();
  const add = (id: string, path: string[]) => {
    const chain = [...path, id].join(' → ');
    if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`mods/${id}: the name of the folder can only have a-z, 0-9 and "-"`);
    if (path.includes(id)) throw new Error(`mods/${id}/mod.json: requires itself: ${chain}`);
    if (!defaults.includes(id) && !others.includes(id)) {
      throw new Error(path.length > 0 ? `mods/${path.at(-1)}/mod.json: requires "${id}", which is not in ${directory}` : `Mod "${id}" is not in ${directory}`);
    }
    const { name = id, description = '', category, requires = [], onlyInOwnModes = false, listed: isListed = true } = manifest(id);
    requires.forEach((required) => add(required, [...path, id]));
    if (found.has(id)) return;
    found.set(id, { id, directory: resolve(folder(id)), isDefault: defaults.includes(id), isListed, name, description, category, requires, onlyInOwnModes, settings: settings[id] });
    checkFiles(found.get(id)!);
  };
  wanted.forEach((id) => add(id, []));
  return [...found.values()];
}
