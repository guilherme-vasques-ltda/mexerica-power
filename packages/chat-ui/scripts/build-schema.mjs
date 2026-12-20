import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { zodToJsonSchema } from 'zod-to-json-schema'

import { CATALOG, CATALOG_LIMITS } from '../src/index.mjs'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
export const SCHEMA_OUTPUT_PATH = path.resolve(SCRIPT_DIR, '../schema/catalog.schema.json')

function blockJsonSchema(def) {
  const { $schema: _drop, ...schema } = zodToJsonSchema(def.envelopeSchema, {
    $refStrategy: 'none',
    target: 'jsonSchema7',
  })

  return {
    ...schema,
    'x-block-id': def.id,
    'x-block-version': def.version,
    'x-limits': def.limits,
  }
}

export function generateCatalogJsonSchema(catalog = CATALOG) {
  const definitions = {}
  const anyOf = []

  for (const def of catalog.definitions) {
    definitions[def.id] = blockJsonSchema(def)
    anyOf.push({ $ref: `#/definitions/${def.id}` })
  }

  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    $id: 'https://mexerica.computer/schemas/chat-ui/v1/catalog.schema.json',
    title: 'Mexerica Chat UI Block Catalog',
    description:
      'Validated inline chat UI block envelopes for Mexerica Desktop, backend, iOS, Android, and CLI.',
    'x-catalog-version': catalog.version,
    'x-block-ids': [...catalog.ids],
    'x-limits': { ...CATALOG_LIMITS },
    anyOf,
    definitions,
  }
}

export function serializeCatalogJsonSchema(catalog = CATALOG) {
  return `${JSON.stringify(generateCatalogJsonSchema(catalog), null, 2)}\n`
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isDirectRun) {
  mkdirSync(path.dirname(SCHEMA_OUTPUT_PATH), { recursive: true })
  writeFileSync(SCHEMA_OUTPUT_PATH, serializeCatalogJsonSchema(), 'utf8')
  console.log(`Wrote ${SCHEMA_OUTPUT_PATH}`)
}
