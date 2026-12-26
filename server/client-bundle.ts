import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, formatMessages, transform, type BuildOptions, type Plugin } from 'esbuild';
import type { ModFiles } from './mod-files.ts';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));

export const clientBundle = {
  absWorkingDir: repositoryRoot, entryPoints: { main: 'modern/src/main.tsx' }, outdir: 'dist',
  bundle: true, format: 'iife', platform: 'browser', target: 'es2022', sourcemap: 'inline', legalComments: 'none',
  jsx: 'automatic', jsxImportSource: 'preact', external: ['/fonts/*', '/images/*'], loader: { '.woff2': 'dataurl' },
} satisfies BuildOptions;

type Folder = Pick<ModFiles, 'directory'>;
const clientOf = ({ directory }: Folder) => ['client.tsx', 'client.ts'].map((file) => join(directory, file)).find(existsSync);
const styleOf = ({ directory }: Folder) => [join(directory, 'style.css')].find(existsSync);
export const hasInterface = (mod: Folder): boolean => Boolean(clientOf(mod) ?? styleOf(mod));

/** A style sheet that browsers understand. They would skip mistakes without a word. */
async function readStyle(path: string): Promise<string> {
  const { code, warnings } = await transform(readFileSync(path, 'utf8'), { loader: 'css', sourcefile: relative(repositoryRoot, path), logLevel: 'silent' });
  if (warnings.length > 0) throw new Error((await formatMessages(warnings, { kind: 'error' })).join(''));
  return code;
}

/** Writes the mods into `modern/src/mods/loaded.ts`, which is empty on disk. */
const withMods = (mods: readonly ModFiles[]): Plugin => ({
  name: 'mods',
  setup({ onLoad }) {
    onLoad({ filter: /[\\/]modern[\\/]src[\\/]mods[\\/]loaded\.ts$/ }, async () => {
      const entries = await Promise.all(mods.map(async (mod, index) => {
        const client = clientOf(mod), style = styleOf(mod);
        return {
          code: client ? `import client${index} from ${JSON.stringify(client)};` : '',
          entry: `{ id: ${JSON.stringify(mod.id)}, client: ${client ? `client${index}` : 'undefined'}, style: ${JSON.stringify(style && await readStyle(style))} }`,
        };
      }));
      return { loader: 'ts', contents: `${entries.map(({ code }) => code).join('\n')}\nexport default [${entries.map(({ entry }) => entry).join(', ')}];` };
    });
  },
});

/** The client with the client.tsx and style.css of these mods. Mistakes name the file and line. Linked mods use this client, wherever they are. */
export async function bundleClient(mods: readonly ModFiles[]): Promise<Record<string, string>> {
  const { outputFiles } = await build({ ...clientBundle, write: false, logLevel: 'silent', plugins: [withMods(mods)], preserveSymlinks: true });
  return Object.fromEntries(outputFiles.map(({ path, text }) => [relative(join(repositoryRoot, 'dist'), path).replaceAll('\\', '/'), text]));
}
