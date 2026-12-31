import assert from 'node:assert/strict'
import { test } from 'node:test'

import { draftWith, revisionOf } from './edits.ts'

import type { ServerProject } from '../../projects/contract.ts'

const repo = (fullName: string, branch = 'main') => ({ fullName, branch })
const from: ServerProject = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Loja',
  folder: 'Mexerica/loja',
  repos: [repo('acme/web'), repo('acme/api')],
  instructions: '',
  visibility: 'private',
  memberIds: [],
  createdBy: 'ana',
  canEdit: true,
  revision: 5,
}

test('a rule saved meanwhile does not get in the way of the draft', () => {
  const now = { ...from, revision: 6, rules: [] }
  const edits = { from, patch: { name: 'Loja Aurora' } }

  assert.equal(revisionOf(now, edits), 6)
  assert.equal(draftWith(now, edits).name, 'Loja Aurora')
})

test('another field changed elsewhere comes along, and the same field is refused', () => {
  const now = { ...from, revision: 6, instructions: 'Use pnpm.' }

  assert.equal(revisionOf(now, { from, patch: { name: 'Loja Aurora' } }), 6)
  assert.equal(draftWith(now, { from, patch: { name: 'Loja Aurora' } }).instructions, 'Use pnpm.')
  assert.equal(revisionOf(now, { from, patch: { instructions: 'Use bun.' } }), 5)
})

test('a repository linked meanwhile joins the list, and one changed elsewhere is refused', () => {
  const edits = { from, patch: { repos: [repo('acme/web')] } }
  const linked = { ...from, revision: 6, repos: [...from.repos, repo('acme/docs')] }

  assert.deepEqual(
    draftWith(linked, edits).repos.map(({ fullName }) => fullName),
    ['acme/web', 'acme/docs'],
  )
  assert.equal(revisionOf(linked, edits), 6)
  assert.equal(
    revisionOf({ ...from, revision: 6, repos: [repo('acme/web', 'dev'), repo('acme/api')] }, edits),
    5,
  )
})
