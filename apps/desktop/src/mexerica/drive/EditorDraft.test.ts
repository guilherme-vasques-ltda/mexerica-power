import assert from 'node:assert/strict'
import { test } from 'node:test'

import { openWork, receive, validDraft } from './EditorDraft.ts'

const draft = { title: 'Title', content: '', folder: '', template: false }

for (const folder of [
  'a\\b',
  'a:b',
  'a*b',
  'a?b',
  'a"b',
  'a<b',
  'a>b',
  'a|b',
  'a\u0000b',
  'a\u001fb',
  'a\u007fb',
  '.',
  '..',
  ' a',
  'a ',
  'a.',
  '/a',
  'a/',
  'a//b',
  `${'a/'.repeat(8)}b`,
  'é'.repeat(128),
  'x'.repeat(256),
]) {
  test(`invalid folder ${JSON.stringify(folder)}`, () =>
    assert.equal(validDraft({ ...draft, folder }), false))
}
for (const folder of [
  '',
  'a/b',
  'é'.repeat(127),
  'x'.repeat(255),
  `${'a/'.repeat(7)}b`,
  'Café',
  'a b',
  'a\u0080b',
]) {
  test(`valid folder ${JSON.stringify(folder)}`, () =>
    assert.equal(validDraft({ ...draft, folder }), true))
}

test('late same-version responses cannot roll back the management sequence or grants', () => {
  const head = {
    ...draft,
    id: 'doc',
    scope: 'personal',
    version: 1,
    sequence: 8,
    grants: [],
  } as import('./contract').DriveDoc
  const work = openWork(head)
  const stale = {
    ...head,
    sequence: 7,
    grants: [{ kind: 'user', id: 'removed', role: 'reader' }],
  } as import('./contract').DriveDoc

  assert.equal(receive(work, stale), work)
})
