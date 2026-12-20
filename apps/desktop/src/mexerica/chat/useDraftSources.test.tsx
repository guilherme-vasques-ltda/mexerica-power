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
  try {
    return renderToStaticMarkup(node)
  } finally {
    Object.assign(globalThis, { window: previous })
    queryClient.clear()
  }
}

test('Create or edit images is offered only in an own saved conversation that can be written', () => {
  const api = { imageStudioList: mock() }

  assert.match(render(<Menu scope={own} />, api), /Create or edit images/)
  assert.doesNotMatch(render(<Menu />, api), /Create or edit images/)
  assert.doesNotMatch(render(<Menu scope={own} readOnly />, api), /Create or edit images/)
  assert.doesNotMatch(render(<Menu scope={own} />, {}), /Create or edit images/)
  assert.equal(api.imageStudioList.mock.calls.length, 0)
})
