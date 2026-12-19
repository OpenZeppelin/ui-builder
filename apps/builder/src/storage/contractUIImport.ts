import { z } from 'zod';

import type { UiKitName } from '@openzeppelin/ui-types';

import { ALL_ECOSYSTEMS } from '../core/ecosystemManager';
import { getWebOrigin } from '../utils/getWebOrigin';
import { describeIssue, importErrorMap } from './importIssueMessages';
import type { ContractUIRecord } from './types';

/**
 * Validation of imported Contract UI configuration files.
 *
 * An import file can come from anyone, so every record is checked against the
 * shape the builder itself saves before anything is written to storage:
 * unknown top-level fields are dropped, types and lengths are enforced, every
 * list and map has a size cap that is checked before its items are, and fields
 * that carry executable content are removed (see `toImportedRecord`).
 */

/** Metadata flag set on records whose contract artifacts were removed on import. */
export const ARTIFACTS_REMOVED_ON_IMPORT_KEY = 'contractArtifactsRemovedOnImport';

/** True when a stored record's contract artifacts were removed when it was imported. */
export function wereArtifactsRemovedOnImport(record: Pick<ContractUIRecord, 'metadata'>): boolean {
  return record.metadata?.[ARTIFACTS_REMOVED_ON_IMPORT_KEY] === true;
}

/** Error whose message is safe and meant to be shown to the user as-is. */
export class ContractUIImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ContractUIImportError';
  }
}

/** A validated record, ready to receive a new id and be stored. */
export type ImportedContractUI = Omit<ContractUIRecord, 'id'> & {
  formConfig: { executionConfig?: ContractUIRecord['executionConfig'] };
};

export type ConfirmRelayerOrigins = (origins: string[]) => Promise<boolean>;

export function getRelayerOrigins(records: ImportedContractUI[]): string[] {
  const origins = new Set<string>();
  for (const record of records) {
    // An export can specify different relayers on the record and the form.
    for (const config of [record.executionConfig, record.formConfig.executionConfig]) {
      if (config?.method === 'relayer' && config.serviceUrl) {
        const origin = getWebOrigin(config.serviceUrl);
        if (origin) origins.add(origin);
      }
    }
  }
  return [...origins];
}

/**
 * Size caps. They only bound what a file can make the builder store; every value the
 * builder itself saves stays well below them. Free text the user types (titles, labels,
 * descriptions, addresses) gets the generous `text` cap.
 */
const LIMITS = {
  configurations: 1_000,
  fields: 500,
  // Values the builder picks from fixed lists (network ids, field types, relayer ids).
  id: 200,
  text: 100_000,
  url: 2_048,
  // Free-form values nested in form settings (default values, options, metadata).
  value: 100_000,
  // Contract definitions (ABIs, specs) can be large; the record itself is capped at 50MB.
  definition: 20 * 1024 * 1024,
  // Items in a free-form list or map nested in form settings (e.g. select options).
  entries: 10_000,
  // Keys of a settings object (a form field, kit or relayer settings, transaction
  // options, contract artifacts). The builder saves a few dozen at most.
  settings: 200,
} as const;

const MAX_LISTED_PROBLEMS = 3;

// Identifier-like values (network ids, field types): no spaces, quotes or markup.
// Saved before a network was picked, a record has an empty network id.
const IDENTIFIER_PATTERN = /^[A-Za-z0-9._:-]*$/;
const PARSE_OPTIONS = { error: importErrorMap };
const text = (max: number = LIMITS.text) => z.string().max(max);
const identifier = z.string().min(1).max(LIMITS.id).regex(IDENTIFIER_PATTERN);
const networkId = z.string().max(LIMITS.id).regex(IDENTIFIER_PATTERN);

// Addresses are stored as typed: the builder autosaves while the user types, and
// generated code only ever uses them as data.
const contractAddress = text();
const eoaAddress = z.string().trim().max(LIMITS.text, 'EOA address is too long');

// Adding a kit to `UiKitName` without listing it here fails the type check.
const UI_KIT_NAME_SET: Record<UiKitName, true> = {
  rainbowkit: true,
  connectkit: true,
  appkit: true,
  'stellar-wallets-kit': true,
  custom: true,
  none: true,
};
const UI_KIT_NAMES = Object.keys(UI_KIT_NAME_SET) as [UiKitName, ...UiKitName[]];

/**
 * A URL setting as the builder saves it: empty, a web URL, or a partly typed draft.
 * Anything that is not an http(s) URL is imported as empty, so the user enters it again.
 */
const webUrlOrEmpty = z
  .string()
  .max(LIMITS.url)
  .transform((value) => (getWebOrigin(value) ? value : ''));

/** A date as JSON holds it. `null` is how an invalid Date serializes. */
const dateLike = z
  .union([text(LIMITS.id), z.number(), z.date(), z.null()])
  .transform((value) => (value === null ? undefined : new Date(value)))
  .refine((date) => date === undefined || !Number.isNaN(date.getTime()), 'Invalid date');

function hasMoreKeysThan(value: object, max: number): boolean {
  let count = 0;
  for (const key in value) {
    if (Object.prototype.hasOwnProperty.call(value, key) && ++count > max) return true;
  }
  return false;
}

/**
 * Caps the number of keys of an object before `schema` parses its values, so an
 * oversized object is rejected without checking each of its values.
 */
function withMaxKeys<T extends z.ZodType>(schema: T, max: number) {
  return z
    .unknown()
    .refine(
      (value) =>
        typeof value !== 'object' ||
        value === null ||
        Array.isArray(value) ||
        !hasMoreKeysThan(value, max),
      `Too many entries (at most ${max})`
    )
    .pipe(schema);
}

/** A map of string keys to `value`, with at most `max` keys. */
function boundedRecord<T extends z.ZodType>(value: T, max: number) {
  return withMaxKeys(z.record(z.string(), value), max);
}

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/** Any JSON value, with a length cap on every string, list and map it contains. */
const jsonValue: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    text(LIMITS.value),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonValue).max(LIMITS.entries),
    boundedRecord(jsonValue, LIMITS.entries),
  ])
);

/**
 * UI kit settings: plain JSON. URL settings become links in the wallet modal, so a value
 * that is not a web URL is imported as empty. (The adapters escape these values when
 * writing wallet config files.)
 */
const kitConfig = boundedRecord(jsonValue, LIMITS.settings).transform((config) =>
  Object.fromEntries(
    Object.entries(config).map(([key, value]) =>
      /url$/i.test(key) && typeof value === 'string' && !getWebOrigin(value)
        ? [key, '']
        : [key, value]
    )
  )
);

// `customCode` is deliberately not listed: it is source code that would be written
// verbatim into the exported app, so it is never imported.
const uiKitConfigSchema = z.object({
  kitName: z.enum(UI_KIT_NAMES),
  kitConfig: kitConfig.optional().default({}),
});

/**
 * Execution settings, including the drafts the builder saves while a method is being
 * set up (e.g. relayer chosen, no relayer picked yet: `relayer: {}`, `serviceUrl: ''`).
 */
const executionConfigSchema = z.discriminatedUnion('method', [
  z.object({
    method: z.literal('eoa'),
    allowAny: z.boolean(),
    specificAddress: eoaAddress.optional(),
  }),
  z.object({
    method: z.literal('relayer'),
    // The user's relayer API key is sent to this URL, so only a web URL is kept.
    serviceUrl: webUrlOrEmpty.optional().default(''),
    relayer: withMaxKeys(
      z
        .object({
          relayerId: text(LIMITS.id).optional(),
          name: text().optional(),
          address: text(LIMITS.id).optional(),
          network: text(LIMITS.id).optional(),
          paused: z.boolean().optional(),
        })
        .catchall(jsonValue),
      LIMITS.settings
    )
      .optional()
      .default({}),
    transactionOptions: boundedRecord(jsonValue, LIMITS.settings).optional(),
  }),
  z.object({ method: z.literal('multisig') }),
]);

const formFieldSchema = withMaxKeys(
  z
    .object({
      id: text(LIMITS.id),
      name: text(),
      label: text(),
      type: identifier,
      placeholder: text().optional(),
      helperText: text().optional(),
      originalParameterType: text().optional(),
    })
    .catchall(jsonValue),
  LIMITS.settings
);

const formConfigSchema = withMaxKeys(
  z
    .object({
      id: text().optional(),
      functionId: text(),
      contractAddress,
      title: text().optional(),
      description: text().optional(),
      fields: z.array(formFieldSchema).max(LIMITS.fields),
      executionConfig: executionConfigSchema.optional(),
      uiKitConfig: uiKitConfigSchema.optional(),
    })
    .catchall(jsonValue),
  LIMITS.settings
);

const contractDefinitionMetadataSchema = z.object({
  fetchedFrom: text(LIMITS.url).optional(),
  contractName: text().optional(),
  compilerVersion: text(LIMITS.id).optional(),
  verificationStatus: z.enum(['verified', 'unverified', 'unknown']).optional(),
  // Dropped when it was saved as an invalid date.
  fetchTimestamp: dateLike.optional(),
  fetchError: text().optional(),
  definitionHash: text(LIMITS.id).optional(),
});

const recordSchema = z.object({
  title: text(),
  ecosystem: z
    .string()
    .refine(
      (value): value is ContractUIRecord['ecosystem'] =>
        (ALL_ECOSYSTEMS as string[]).includes(value),
      'Unknown ecosystem'
    ),
  networkId,
  contractAddress,
  functionId: text(),
  formConfig: formConfigSchema,
  executionConfig: executionConfigSchema.optional(),
  uiKitConfig: uiKitConfigSchema.optional(),
  metadata: z
    .object({
      isManuallyRenamed: z.boolean().optional(),
      [ARTIFACTS_REMOVED_ON_IMPORT_KEY]: z.boolean().optional(),
    })
    .optional(),
  contractDefinition: text(LIMITS.definition).optional(),
  contractDefinitionOriginal: text(LIMITS.definition).optional(),
  contractDefinitionSource: z.enum(['fetched', 'manual']).optional(),
  contractDefinitionMetadata: contractDefinitionMetadataSchema
    .transform(({ fetchTimestamp, ...metadata }) => ({
      ...metadata,
      ...(fetchTimestamp && { fetchTimestamp }),
    }))
    .optional(),
  // Accepted so older files still import, then always dropped (see toImportedRecord).
  contractDefinitionArtifacts: boundedRecord(z.unknown(), LIMITS.settings).optional(),
  createdAt: dateLike.optional(),
  updatedAt: dateLike.optional(),
});

type ValidatedRecord = z.infer<typeof recordSchema>;

const exportFileSchema = z.object({
  version: z.string().min(1).max(LIMITS.id),
  configurations: z.array(z.unknown()).max(LIMITS.configurations),
});

/**
 * Parses and validates an exported configuration file.
 *
 * The import is all-or-nothing: if any record is invalid, nothing is returned
 * and the error lists the first problems found.
 *
 * @param jsonData The raw file content.
 * @returns The sanitized records, in file order.
 * @throws ContractUIImportError with a user-facing message when the file or a record is invalid.
 */
export function parseContractUIExport(jsonData: string): ImportedContractUI[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonData);
  } catch {
    throw new ContractUIImportError('The file is not valid JSON.');
  }

  const file = exportFileSchema.safeParse(parsed, PARSE_OPTIONS);
  if (!file.success) {
    throw new ContractUIImportError(
      `This is not a Contract UI export file (${describeIssue(file.error.issues[0])}).`
    );
  }

  const problems: string[] = [];
  const records: ImportedContractUI[] = [];

  file.data.configurations.forEach((candidate, index) => {
    const result = recordSchema.safeParse(candidate, PARSE_OPTIONS);
    if (result.success) {
      records.push(toImportedRecord(result.data));
    } else {
      problems.push(
        `${describeRecord(candidate, index)}: ${describeIssue(result.error.issues[0])}`
      );
    }
  });

  if (problems.length > 0) {
    throw new ContractUIImportError(formatProblems(problems));
  }

  return records;
}

/**
 * Turns a validated record into what gets stored.
 *
 * Contract definition artifacts are always dropped: for some ecosystems (e.g. Midnight)
 * they include compiled contract code that runs when the entry is opened. The user
 * re-uploads them from the contract step; the flag tells the builder to ask for it.
 * Wallet config source code is dropped for the same reason.
 */
function toImportedRecord(record: ValidatedRecord): ImportedContractUI {
  const { contractDefinitionArtifacts, metadata, createdAt, updatedAt, ...rest } = record;
  const hadArtifacts =
    !!contractDefinitionArtifacts && Object.keys(contractDefinitionArtifacts).length > 0;
  const artifactsRemoved = hadArtifacts || metadata?.[ARTIFACTS_REMOVED_ON_IMPORT_KEY] === true;
  const now = new Date();

  return {
    ...rest,
    // The schemas above check the fields the builder reads; the remaining nested
    // settings are plain JSON, so these narrowings to the stored types are safe.
    formConfig: rest.formConfig as unknown as ImportedContractUI['formConfig'],
    executionConfig: rest.executionConfig as ContractUIRecord['executionConfig'],
    uiKitConfig: rest.uiKitConfig as ContractUIRecord['uiKitConfig'],
    metadata: {
      ...(metadata?.isManuallyRenamed !== undefined && {
        isManuallyRenamed: metadata.isManuallyRenamed,
      }),
      ...(artifactsRemoved && { [ARTIFACTS_REMOVED_ON_IMPORT_KEY]: true }),
    },
    createdAt: createdAt ?? now,
    updatedAt: updatedAt ?? now,
  };
}

function describeRecord(candidate: unknown, index: number): string {
  const title =
    candidate && typeof candidate === 'object' && 'title' in candidate
      ? (candidate as { title: unknown }).title
      : undefined;
  const label = `Configuration ${index + 1}`;
  return typeof title === 'string' && title.length > 0
    ? `${label} ("${truncate(title, 60)}")`
    : label;
}

function formatProblems(problems: string[]): string {
  const listed = problems.slice(0, MAX_LISTED_PROBLEMS);
  const remaining = problems.length - listed.length;
  const suffix = remaining > 0 ? `; and ${remaining} more` : '';
  return `Nothing was imported. Invalid configuration data — ${listed.join('; ')}${suffix}.`;
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}
