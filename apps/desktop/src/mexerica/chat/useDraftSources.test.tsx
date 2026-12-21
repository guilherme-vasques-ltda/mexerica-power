import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import type { ChatImageScope } from '../../../shared/mexerica/chat-images'

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'owner' }) }))
mock.module('../drive/useDriveEnabled', () => ({ useDriveEnabled: () => false }))
mock.module('../../components/ui/menu', () => ({
  MenuItem: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}))
const { useDraftSources } = await import('./useDraftSources')
const own: ChatImageScope = { teamId: 'team', sessionId: 'session' }

function Menu({ readOnly = false, scope }: { readOnly?: boolean; scope?: ChatImageScope }) {
  const sources = useDraftSources(
    { ref: { current: null }, readText: () => '', syncEmpty: () => {} },
    readOnly,
    'draft',
    'team',
    scope,
  )

  return <>{sources.items}</>
}

function render(node: React.ReactNode, api: Record<string, unknown>) {
  const previous = globalThis.window

  Object.assign(globalThis, { window: { api } })
  queryClient.setQueryData(queryKeys.engineEnabled('owner'), true)
  queryClient.setQueryData([...queryKeys.team('team'), 'public-search', 'session'], true)
  try {
    return renderToStaticMarkup(node)
  } finally {
    Object.assign(globalThis, { window: previous })
    queryClient.clear()
  }
}

test('a writable Bot chat can show all three independent choices', () => {
  const api = {
    imageStudioList: mock(),
    mexericaPublicSearchAvailable: mock(),
    mexericaPublicSearchPreview: mock(),
    mexericaPublicSearchConfirm: mock(),
    metaPdf: Object.fromEntries(
      ['connection', 'connect', 'revoke', 'test', 'available', 'preview', 'run', 'discard'].map(
        (name) => [name, mock()],
      ),
    ),
  }
  const html = render(<Menu scope={own} />, api)

  assert.match(html, /Create or edit images/)
  assert.match(html, /Ask Meta about a PDF/)
  assert.match(html, /Search the web/)
  assert.equal(render(<Menu scope={own} readOnly />, api), '')
  assert.equal(api.mexericaPublicSearchConfirm.mock.calls.length, 0)
  assert.equal(api.metaPdf.run.mock.calls.length, 0)
})

test('Create or edit images is offered only in an own saved conversation that can be written', () => {
  const api = { imageStudioList: mock() }

  assert.match(render(<Menu scope={own} />, api), /Create or edit images/)
  assert.doesNotMatch(render(<Menu />, api), /Create or edit images/)
  assert.doesNotMatch(render(<Menu scope={own} readOnly />, api), /Create or edit images/)
  assert.doesNotMatch(render(<Menu scope={own} />, {}), /Create or edit images/)
  assert.equal(api.imageStudioList.mock.calls.length, 0)
})
