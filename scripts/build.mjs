import {mkdir, writeFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {clientBundle} from '../server/client-bundle.ts';
import {dataSchema, manifestSchema} from '../server/mods/schema.ts';

// A server whose mods change the client builds it again with them.
await build(clientBundle);
// The format of mods, for suggestions and warnings in editors.
await mkdir('dist/schemas', {recursive: true});
for (const [name, schema] of Object.entries({data: dataSchema, mod: manifestSchema})) await writeFile(`dist/schemas/${name}.schema.json`, JSON.stringify(schema));
