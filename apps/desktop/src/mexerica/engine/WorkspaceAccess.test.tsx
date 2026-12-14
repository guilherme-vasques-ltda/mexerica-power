import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { WorkspaceAccess } from './WorkspaceAccess'

const target = { teamId: 'team', sessionId: 'bot', runtimeId: 'fixture' }

test('a reader-only server cannot offer edits and a busy bot cannot grant or revoke', () => {
  const reader = renderToStaticMarkup(<WorkspaceAccess {...target} version={1} />)
  const editor = renderToStaticMarkup(<WorkspaceAccess {...target} version={2} disabled />)

  assert.match(reader, /Read only/u)
  assert.match(reader, /Disconnect/u)
  assert.doesNotMatch(reader, />Edit</u)
  assert.match(editor, />Edit</u)
  assert.equal(editor.match(/<button[^>]*\sdisabled=""/gu)?.length, 3)
})
