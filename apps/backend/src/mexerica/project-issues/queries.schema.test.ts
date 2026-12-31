import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from 'bun:test'
import { buildSchema, parse, validate } from 'graphql'

import * as queries from './queries'

const schema = buildSchema(
  readFileSync(join(import.meta.dir, '../linear/linear-schema.fixture.graphql'), 'utf8'),
)

test('every GraphQL document of project issues validates against the public schema fixture', () => {
  const documents = Object.entries(queries)

  expect(documents).toHaveLength(16)
  for (const [name, document] of documents) {
    const errors = validate(schema, parse(document)).map((error) => error.message)

    expect({ name, errors }).toEqual({ name, errors: [] })
  }
})
