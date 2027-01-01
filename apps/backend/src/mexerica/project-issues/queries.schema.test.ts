import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from 'bun:test'
import { buildSchema, parse, validate, Kind } from 'graphql'

import * as comments from './comment-queries'
import * as hierarchy from './hierarchy-queries'
import * as queries from './queries'
import * as sync from './sync-queries'

import type { FieldNode, SelectionSetNode } from 'graphql'

const schema = buildSchema(
  readFileSync(join(import.meta.dir, '../linear/linear-schema.fixture.graphql'), 'utf8'),
)

const documents = Object.entries({ ...queries, ...hierarchy, ...comments, ...sync }).filter(
  (entry): entry is [string, string] =>
    typeof entry[1] === 'string' && /^\s*(?:query|mutation)\b/u.test(entry[1]),
)

/** Linear's rule: a property 0.1, an object 1, a connection multiplies by `first` (50 if unsaid). */
function cost(set: SelectionSetNode): number {
  return set.selections.reduce((total, each) => total + fieldCost(each as FieldNode), 0)
}

function fieldCost(field: FieldNode): number {
  const set = field.selectionSet

  if (!set) return 0.1
  const nodes = set.selections.find(
    (each): each is FieldNode => each.kind === Kind.FIELD && each.name.value === 'nodes',
  )

  if (!nodes?.selectionSet) return 1 + cost(set)
  const first = field.arguments?.find((each) => each.name.value === 'first')?.value
  const size = first?.kind === Kind.INT ? Number(first.value) : 50
  const rest = set.selections.filter((each) => each !== nodes) as FieldNode[]

  return (
    size * (1 + cost(nodes.selectionSet)) + rest.reduce((sum, each) => sum + fieldCost(each), 0)
  )
}

test('every GraphQL document of project issues validates against the public schema fixture', () => {
  expect(documents).toHaveLength(24)
  for (const [name, document] of documents) {
    const errors = validate(schema, parse(document)).map((error) => error.message)

    expect({ name, errors }).toEqual({ name, errors: [] })
  }
})

test("every document stays clearly under Linear's 10,000 points for one query", () => {
  const points = documents.map(([name, document]) => {
    const operation = parse(document).definitions[0]

    if (operation?.kind !== Kind.OPERATION_DEFINITION) throw new Error(name)

    return [name, Math.ceil(cost(operation.selectionSet))] as const
  })

  for (const [name, total] of points) expect([name, total < 8000]).toEqual([name, true])
  console.log(Object.fromEntries(points.filter(([, total]) => total > 500)))
})
