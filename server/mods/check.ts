/** The part of JSON Schema that `schema.ts` uses, with `reference` for IDs that any loaded mod can add. */
export interface Schema {
  description?: string;
  $ref?: string;
  type?: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean';
  enum?: readonly unknown[];
  examples?: readonly unknown[];
  pattern?: string;
  minimum?: number;
  maximum?: number;
  properties?: Record<string, Schema>;
  additionalProperties?: Schema | false;
  propertyNames?: Schema;
  required?: readonly string[];
  /** Exactly one of these fields. */
  oneOf?: readonly { required: readonly string[] }[];
  items?: Schema;
  /** Values of different types. */
  anyOf?: readonly Schema[];
  $defs?: Record<string, Schema>;
  /** Code can have a function here instead. */
  'x-function'?: true;
  'x-reference'?: Reference;
  /** Groups such as `weapons/*` work too. */
  'x-pattern'?: true;
}

/** Gets every ID that is not an original one. Mods can add those. */
export type Refer = (reference: { kind: Reference; id: string; path: string; isPattern?: boolean }) => void;

export type Reference = 'cards' | 'categories' | 'elements' | 'curses' | 'guardians' | 'modes' | 'abilities';

const typeOf = (value: unknown): string => Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
const typeNames: Record<string, string> = {
  object: 'an object', array: 'a list', string: 'a text', number: 'a number', integer: 'a whole number', boolean: 'true or false',
};
const show = (value: unknown): string => {
  const text = JSON.stringify(value) ?? String(value);
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
};

function distance(first: string, second: string): number {
  let row = Array.from({ length: second.length + 1 }, (_, index) => index);
  for (const [index, letter] of [...first].entries()) {
    const next = [index + 1];
    for (let column = 0; column < second.length; column++) {
      next.push(Math.min(next[column] + 1, row[column + 1] + 1, row[column] + (letter === second[column] ? 0 : 1)));
    }
    row = next;
  }
  return row[second.length];
}

/** `unknown field "crads" (did you mean "cards"?)` */
export function unknown(what: string, name: string, known: Iterable<string>): string {
  const [closest] = [...known].map((other) => ({ other, steps: distance(name.toLowerCase(), other.toLowerCase()) }))
    .sort((first, second) => first.steps - second.steps);
  const isClose = closest && closest.steps <= Math.max(1, Math.floor(name.length / 2));
  return `unknown ${what} "${name}"${isClose ? ` (did you mean "${closest.other}"?)` : ''}`;
}

/**
 * Compares a value with a schema and throws at the first mistake. IDs that are not original go to
 * `refer`, because they can only be looked up once every mod has loaded.
 */
export function checkValue(root: Schema, value: unknown, refer: Refer = () => {}): void {
  const visit = (schema: Schema, value: unknown, path: string): void => {
    const fail = (problem: string): never => {
      throw new Error(path ? `${path}: ${problem}` : problem);
    };
    if (typeof value === 'function') return schema['x-function'] ? undefined : fail('cannot be a function');
    if (schema.$ref) return visit(root.$defs![schema.$ref.split('/').at(-1)!], value, path);
    if (schema.anyOf) {
      const type = typeOf(value);
      const match = schema.anyOf.map((option) => option.$ref ? root.$defs![option.$ref.split('/').at(-1)!] : option)
        .find((option) => (option.type === 'integer' ? 'number' : option.type) === type);
      if (!match) return fail(`must be ${schema.anyOf.map(({ type, $ref }) => typeNames[type ?? 'object'] ?? $ref).join(' or ')}, not ${show(value)}`);
      return visit(match, value, path);
    }
    const isType = schema.type === 'integer' ? Number.isInteger(value) : typeOf(value) === schema.type;
    if (schema.type && !isType) return fail(`must be ${typeNames[schema.type]}, not ${show(value)}`);
    if (schema.enum && !schema.enum.includes(value)) {
      return fail(typeof value === 'string' && schema.enum.every((option) => typeof option === 'string')
        ? `${unknown('value', value, schema.enum as string[])}. Possible: ${schema.enum.join(', ')}`
        : `must be ${schema.enum.map(show).join(' or ')}, not ${show(value)}`);
    }
    if (typeof value === 'number' && (value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity))) {
      return fail(`must be ${schema.maximum === undefined ? `at least ${schema.minimum}` : `from ${schema.minimum} to ${schema.maximum}`}, not ${value}`);
    }
    if (typeof value === 'string') {
      if (schema.pattern && !new RegExp(schema.pattern).test(value)) return fail(`${show(value)} is not allowed: ${schema.description}`);
      const kind = schema['x-reference'];
      if (kind && !schema.examples?.includes(value)) refer({ kind, id: value, path, isPattern: schema['x-pattern'] });
    } else if (Array.isArray(value)) {
      if (schema.items) value.forEach((item, index) => visit(schema.items!, item, `${path}[${index}]`));
    } else if (typeOf(value) === 'object') {
      visitObject(schema, value as Record<string, unknown>, path, fail);
    }
  };
  const visitObject = (
    { properties = {}, additionalProperties, propertyNames, required = [], oneOf }: Schema,
    value: Record<string, unknown>, path: string, fail: (problem: string) => never,
  ): void => {
    for (const [key, field] of Object.entries(value)) {
      if (field === undefined) continue;
      const place = path ? `${path}.${key}` : key;
      if (Object.hasOwn(properties, key)) {
        visit(properties[key], field, place);
      } else if (additionalProperties) {
        if (propertyNames) visit(propertyNames, key, place);
        visit(additionalProperties, field, place);
      } else if (additionalProperties === false) {
        fail(unknown('field', key, Object.keys(properties)));
      }
    }
    const missing = required.find((key) => value[key] === undefined);
    if (missing) fail(`"${missing}" is missing`);
    if (oneOf) {
      const choices = oneOf.flatMap(({ required }) => required);
      const found = choices.filter((key) => key in value);
      if (found.length !== 1) fail(`needs exactly one of ${choices.join(', ')}${found.length ? `, but has ${found.join(' and ')}` : ''}`);
    }
  };
  visit(root, value, '');
}
