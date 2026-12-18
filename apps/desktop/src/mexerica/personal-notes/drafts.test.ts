import assert from 'node:assert/strict'
import { test } from 'node:test'

import * as people from '../personal-people/drafts.ts'

import * as notes from './drafts.ts'

const A = { server: 'https://lab.invalid', teamId: 'a'.repeat(24), userId: '1'.repeat(24) }
const B = { ...A, userId: '2'.repeat(24) }
const otherTeam = { ...A, teamId: 'b'.repeat(24) }

for (const [area, drafts] of [
  ['notes', notes],
  ['people', people],
] as const) {
  test(`${area}: a draft is found only by its own server, team, person and item`, () => {
    drafts.keepDraft(drafts.draftKey(A, 'item'), 'texto de A')
    assert.equal(drafts.takeDraft(drafts.draftKey(B, 'item')), undefined)
    assert.equal(drafts.takeDraft(drafts.draftKey(otherTeam, 'item')), undefined)
    assert.equal(drafts.takeDraft(drafts.draftKey(A, 'item')), 'texto de A')
    assert.equal(drafts.takeDraft(drafts.draftKey(A, 'item')), undefined, 'taken once')
  })

  test(`${area}: a discarded draft is not kept by the closing editor`, () => {
    const key = drafts.draftKey(A, 'item')

    drafts.discardDraft(key)
    drafts.keepDraft(key, 'texto descartado')
    assert.equal(drafts.takeDraft(key), undefined)
    drafts.keepDraft(key, 'texto novo')
    assert.equal(drafts.takeDraft(key), 'texto novo')
  })

  test(`${area}: a refusal clears only that account and team`, () => {
    drafts.keepDraft(drafts.draftKey(A, 'one'), 'A1')
    drafts.keepDraft(drafts.draftKey(A, 'two'), 'A2')
    drafts.keepDraft(drafts.draftKey(B, 'one'), 'B1')
    drafts.dropScopeDrafts(A)
    assert.equal(drafts.takeDraft(drafts.draftKey(A, 'one')), undefined)
    assert.equal(drafts.takeDraft(drafts.draftKey(A, 'two')), undefined)
    assert.equal(drafts.takeDraft(drafts.draftKey(B, 'one')), 'B1')
  })
}
