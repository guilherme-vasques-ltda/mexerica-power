import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { WorkspaceAccess } from './WorkspaceAccess'

const target = { teamId: 'team', sessionId: 'bot', runtimeId: 'fixture' }

test('screen mode cannot combine with file, terminal or connector grants', () => {
  const html = renderToStaticMarkup(<WorkspaceAccess {...target} version={5} />)

  assert.match(html, /TextEdit/u)
  assert.match(html, /Disconnect/u)
  assert.doesNotMatch(html, /MCP servers|Choose folder|Terminal|>Edit</u)
})

test('the connector and skill choice is separate from terminal and absent on older servers', () => {
  const terminal = renderToStaticMarkup(<WorkspaceAccess {...target} version={3} />)
  const resources = renderToStaticMarkup(<WorkspaceAccess {...target} version={4} />)

  assert.doesNotMatch(terminal, /MCP servers/u)
  assert.match(resources, /MCP servers · Skills/u)
  assert.match(resources, />Terminal</u)
})

test('a reader-only server cannot offer edits and a busy bot cannot grant or revoke', () => {
  const reader = renderToStaticMarkup(<WorkspaceAccess {...target} version={1} />)
  const editor = renderToStaticMarkup(<WorkspaceAccess {...target} version={2} disabled />)

  assert.match(reader, /Read only/u)
  assert.match(reader, /Disconnect/u)
  assert.doesNotMatch(reader, />Edit</u)
  assert.match(editor, />Edit</u)
  assert.equal(editor.match(/<button[^>]*\sdisabled=""/gu)?.length, 3)
})
