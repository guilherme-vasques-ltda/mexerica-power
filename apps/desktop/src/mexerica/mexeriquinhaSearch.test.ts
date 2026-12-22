import assert from 'node:assert/strict'
import test from 'node:test'

import { MEXERIQUINHA_ROLES } from './mexeriquinhas.ts'
import { searchRoles } from './mexeriquinhaSearch.ts'

// What the app shows in Portuguese, for the roles and categories these tests look for.
const text = {
  role: { contamora: 'Contabilidade', codaba: 'Desenvolvedor' } as Record<string, string>,
  category: { financas: 'Finanças', tecnologia: 'Tecnologia' } as Record<string, string>,
}
const ids = (query: string) => searchRoles(query, text).map(({ id }) => id)

test('no query lists every role in catalog order', () => {
  assert.deepEqual(
    ids(''),
    MEXERIQUINHA_ROLES.map(({ id }) => id),
  )
  assert.deepEqual(
    ids('   '),
    MEXERIQUINHA_ROLES.map(({ id }) => id),
  )
  assert.equal(ids('').length, 119)
})

test('finds a role by alias, by name and by its text in the app language', () => {
  assert.ok(ids('dev').includes('codaba'))
  assert.ok(ids('Codaba').includes('codaba'))
  assert.ok(ids('contabil').includes('contamora'))
  assert.ok(ids('desenvolv').includes('codaba'))
})

test('finds the helper roles by the profession people still type', () => {
  for (const [query, id] of [
    ['personal trainer', 'bananafit'],
    ['nutricionista', 'saladinha'],
    ['psicologa', 'calmaca'],
    ['terapeuta', 'abracai'],
  ] as const)
    assert.ok(ids(query).includes(id), query)
})

test('finds every role of a category by its name, without accents or case', () => {
  const finance = MEXERIQUINHA_ROLES.filter(({ category }) => category === 'financas').map(
    ({ id }) => id,
  )

  assert.ok(finance.length > 1)
  for (const query of ['financas', 'FINANÇAS', 'Finanças'])
    for (const id of finance) assert.ok(ids(query).includes(id), `${query} ${id}`)
  assert.deepEqual(ids('CONTABIL'), ids('contábil'))
})

test('text that matches nothing finds nothing', () => {
  assert.deepEqual(ids('zzzz'), [])
})
