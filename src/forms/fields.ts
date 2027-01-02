import type { StandardSchemaV1 } from './standard';
import type { FormFuzzField, FormFuzzGroup, FormFuzzInputType } from './types';

type Json = Record<string, unknown>;

/** What the schema says about one field, from its Standard JSON Schema. */
export interface SchemaField {
  name: string;
  required: boolean;
  type?: string;
  format?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
}

export interface SchemaShape {
  /** `undefined` when the schema has no usable JSON Schema. */
  fields?: SchemaField[];
  note?: string;
}

const num = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/**
 * Reads field names, types, formats and limits from the schema's Standard
 * JSON Schema. Zod refuses to describe some types (dates, transforms) unless
 * told to leave them open, so a refusal is retried that way once.
 */
export function readSchemaShape(schema: StandardSchemaV1): SchemaShape {
  const std = schema['~standard'];
  if (!std.jsonSchema) {
    return {
      note: `${std.vendor} schema has no Standard JSON Schema: fields come from \`valid\` and their inputs' types, and the corpus has no schema limits to aim at.`,
    };
  }
  let json: Json;
  try {
    json = std.jsonSchema.input({ target: 'draft-2020-12' });
  } catch {
    try {
      json = std.jsonSchema.input({
        target: 'draft-2020-12',
        libraryOptions: { unrepresentable: 'any' },
      });
    } catch (error) {
      return {
        note: `${std.vendor} could not describe the schema as JSON Schema (${(error as Error).message}): fields come from \`valid\` and their inputs' types.`,
      };
    }
  }
  const properties = json.properties as Record<string, Json> | undefined;
  if (json.type !== 'object' || !properties) {
    return {
      note: 'The schema is not an object schema with properties: fields come from `valid`.',
    };
  }
  const required = new Set(
    Array.isArray(json.required) ? (json.required as string[]) : [],
  );
  return {
    fields: Object.entries(properties).map(([name, property]) => ({
      name,
      required: required.has(name),
      ...describe(property),
    })),
  };
}

/** One property's type, format and limits; unions use their first typed branch. */
function describe(property: Json): Omit<SchemaField, 'name' | 'required'> {
  const branches = (property.anyOf ?? property.oneOf) as Json[] | undefined;
  const main =
    branches?.find((branch) => branch.type && branch.const === undefined) ??
    property;
  const type = Array.isArray(main.type)
    ? (main.type as string[]).find((t) => t !== 'null')
    : (main.type as string | undefined);
  return {
    type,
    format: typeof main.format === 'string' ? main.format : undefined,
    minLength: num(main.minLength),
    maxLength: num(main.maxLength),
    minimum: num(main.minimum) ?? num(main.exclusiveMinimum),
    maximum: num(main.maximum) ?? num(main.exclusiveMaximum),
  };
}

const INPUT_TYPES: readonly string[] = [
  'text',
  'search',
  'email',
  'url',
  'tel',
  'password',
  'number',
  'date',
];

/** The input type form fuzz drives, or why it cannot drive the element. */
export function inputType(
  element: Element,
): { type: FormFuzzInputType } | { reason: string } {
  if (element.tagName === 'TEXTAREA') return { type: 'textarea' };
  if (element.tagName !== 'INPUT') {
    return { reason: `its element is a <${element.tagName.toLowerCase()}>` };
  }
  const { type, readOnly } = element as HTMLInputElement;
  // Such as the box of a library's dropdown.
  if (readOnly && element.matches('[role="combobox"]')) {
    return { reason: 'its input is read-only, so nobody can type into it' };
  }
  if (!INPUT_TYPES.includes(type)) {
    return {
      reason: `its input is type="${type}", which form fuzz does not drive yet`,
    };
  }
  return { type: type as FormFuzzInputType };
}

/** The corpus a field gets: the input's type first, then the schema's. */
export function groupFor(
  type: FormFuzzInputType,
  element: Element,
  schema: SchemaField | undefined,
): FormFuzzGroup {
  if (type === 'number') return 'number';
  if (type === 'date') return 'date';
  if (type === 'email' || schema?.format === 'email') return 'email';
  if (type === 'url' || schema?.format === 'uri' || schema?.format === 'url') {
    return 'url';
  }
  if (schema?.format === 'date' || schema?.format === 'date-time')
    return 'date';
  const mode = element.getAttribute('inputmode');
  if (
    mode === 'decimal' ||
    mode === 'numeric' ||
    schema?.type === 'number' ||
    schema?.type === 'integer'
  ) {
    return 'number';
  }
  if (type === 'tel') return 'tel';
  return 'text';
}

/** A field's limits for the report and the corpus. */
export function limitsFor(
  element: Element | undefined,
  schema: SchemaField | undefined,
): FormFuzzField['limits'] {
  const attribute =
    element && 'maxLength' in element
      ? (element as HTMLInputElement).maxLength
      : -1;
  return {
    required: schema?.required ?? false,
    minLength: schema?.minLength,
    maxLength: schema?.maxLength,
    minimum: schema?.minimum,
    maximum: schema?.maximum,
    integer: schema?.type === 'integer' || undefined,
    format: schema?.format,
    maxlengthAttribute: attribute >= 0 ? attribute : undefined,
  };
}

/** Finds a field's element in the form: the `fields` selector, or the control named after it. */
export function findElement(
  form: HTMLFormElement,
  name: string,
  selector: string | undefined,
): Element | undefined {
  if (selector) return form.querySelector(selector) ?? undefined;
  return namedControls(form, name)[0];
}

/** Every control of the form with this name or id. */
export function namedControls(form: HTMLFormElement, name: string): Element[] {
  const control = form.elements.namedItem(name);
  if (!control) return [];
  // A RadioNodeList when several controls share the name.
  return control instanceof Element
    ? [control]
    : ([...control] as unknown as Element[]);
}
