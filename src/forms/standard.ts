// The parts of Standard Schema (https://standardschema.dev) that form fuzz
// reads, declared here so react-chaos needs no dependency: any validator that
// implements the spec (Zod 3.24+, Valibot 1, ArkType 2) fits.

/** One problem a validator found. `path` leads to the field, if any. */
export interface StandardIssue {
  readonly message: string;
  readonly path?: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }>;
}

/** What `~standard.validate` returns: the parsed value, or the issues. */
export type StandardResult =
  | { readonly value: unknown; readonly issues?: undefined }
  | { readonly issues: ReadonlyArray<StandardIssue> };

/**
 * A Standard Schema. `jsonSchema` is the optional Standard JSON Schema
 * extension (Zod 4.2+, ArkType 2.1.28+, Valibot through
 * `toStandardJsonSchema()`); form fuzz reads field types, formats and limits
 * from it, and falls back to the inputs' own types without it.
 */
export interface StandardSchemaV1 {
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (
      value: unknown,
    ) => StandardResult | Promise<StandardResult>;
    readonly jsonSchema?: {
      readonly input: (options: {
        readonly target: 'draft-2020-12';
        readonly libraryOptions?: Record<string, unknown>;
      }) => Record<string, unknown>;
    };
  };
}
