import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  iconFileReason,
  iconLinkAllowed,
  mcpIconPath,
  mcpIconsUnavailable,
  parseMcpIcons,
} from '../../shared/mexerica/mcp-icons.ts'

test('the icons answer keeps only PNG data URLs, and an unknown answer is null', () => {
  assert.deepEqual(
    parseMcpIcons({
      version: 1,
      icons: [
        { serverId: 'a', image: 'data:image/png;base64,iVBORw0KGgo=' },
        { serverId: 'b', image: 'data:image/svg+xml;base64,PHN2Zy8+' },
        { serverId: 'c', image: 'https://example.com/x.png' },
        { serverId: 4, image: 'data:image/png;base64,AAAA' },
        null,
      ],
    }),
    { a: 'data:image/png;base64,iVBORw0KGgo=' },
  )
  assert.equal(parseMcpIcons({ version: 2, icons: [] }), null)
  assert.equal(parseMcpIcons(null), null)
})

test('a picked file must be a PNG, JPG or SVG of 512 KB at most', () => {
  assert.equal(iconFileReason({ type: 'image/png', size: 1000 }), null)
  assert.equal(iconFileReason({ type: 'image/svg+xml', size: 512 * 1024 }), null)
  assert.equal(iconFileReason({ type: 'image/gif', size: 10 }), 'type')
  assert.equal(iconFileReason({ type: 'text/html', size: 10 }), 'type')
  assert.equal(iconFileReason({ type: 'image/jpeg', size: 512 * 1024 + 1 }), 'size')
})

test('an icon link is https only, with no sign-in in it', () => {
  assert.equal(iconLinkAllowed('https://example.com/icon.png'), true)
  assert.equal(iconLinkAllowed('  https://example.com/icon.svg '), true)
  assert.equal(iconLinkAllowed('http://example.com/icon.png'), false)
  assert.equal(iconLinkAllowed('data:image/png;base64,AAAA'), false)
  assert.equal(iconLinkAllowed('file:///etc/passwd'), false)
  assert.equal(iconLinkAllowed('https://user:pass@example.com/icon.png'), false)
  assert.equal(iconLinkAllowed('not a link'), false)
  assert.equal(iconLinkAllowed(`https://example.com/${'a'.repeat(2048)}`), false)
})

test('the icon path escapes the ids', () => {
  assert.equal(mcpIconPath('t/1', 's 2'), '/teams/t%2F1/mcp-connection-icons/s%202')
})

test('a server without the icons API, or a member who may not read it, keeps the plug', () => {
  assert.equal(mcpIconsUnavailable('route_not_found'), true)
  assert.equal(mcpIconsUnavailable('not_found'), true)
  assert.equal(mcpIconsUnavailable('forbidden'), true)
  assert.equal(mcpIconsUnavailable('internal_error'), false)
  assert.equal(mcpIconsUnavailable(undefined), false)
})
