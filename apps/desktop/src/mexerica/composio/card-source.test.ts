// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

import { cardSource, googleSource, THROUGH_PLUGINS } from './card-source.ts'

test('every connector the server signs in through Mexerica Plugins is listed', () => {
  const folder = new URL('../../../../backend/src/lib/byos/', import.meta.url)
  const linked = readdirSync(folder)
    .filter((file) => file.endsWith('.ts'))
    .flatMap((file) =>
      [
        ...readFileSync(new URL(file, folder), 'utf8').matchAll(
          /(?:function |connectLink: )(\w+)ConnectLink\b/gu,
        ),
      ].map(([, name]) => name),
    )

  assert.deepEqual(linked.toSorted(), [...THROUGH_PLUGINS].toSorted())
})

test('a card of its own is not proof of a native sign-in', () => {
  assert.equal(cardSource('trello', []), 'plugins')
  assert.equal(cardSource('github', []), 'native')
  assert.equal(cardSource('mcp', []), 'native')
  assert.equal(cardSource('mcp', [{ provider: 'mcp' }]), null)
})

test('Google is native only with the team’s own OAuth client', () => {
  const client = { clientId: 'x.apps.googleusercontent.com', composio: true, directOAuth: true }

  assert.equal(googleSource(client), 'native')
  assert.equal(googleSource({ ...client, clientId: null }), 'plugins')
  assert.equal(googleSource({ ...client, directOAuth: false }), 'plugins')
  assert.equal(googleSource(null), null)
})
