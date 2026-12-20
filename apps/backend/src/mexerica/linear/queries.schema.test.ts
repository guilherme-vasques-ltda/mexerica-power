import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from 'bun:test'
import { buildSchema, parse, validate } from 'graphql'

import * as queries from './queries'
import * as writeQueries from './write-queries'

const schema = buildSchema(
  readFileSync(join(import.meta.dir, 'linear-schema.fixture.graphql'), 'utf8'),
)

const fixedDocuments: { name: string; document: string }[] = []

for (const [name, value] of Object.entries({ ...queries, ...writeQueries }))
  if (typeof value === 'string') fixedDocuments.push({ name, document: value })
const searchOrders = [
  'updated_desc',
  'updated_asc',
  'created_desc',
  'created_asc',
  'priority',
] as const
const documents: { name: string; document: string }[] = [
  ...fixedDocuments,
  { name: 'searchIssuesQuery', document: queries.searchIssuesQuery() },
  ...searchOrders.map((order) => ({
    name: `searchIssuesQuery(${order})`,
    document: queries.searchIssuesQuery(order),
  })),
]

test('every fixed Linear GraphQL document validates against the public schema fixture', () => {
  expect(documents).toHaveLength(37)
  for (const { name, document } of documents) {
    const errors = validate(schema, parse(document)).map((error) => error.message)

    expect({ name, errors }).toEqual({ name, errors: [] })
  }
})
