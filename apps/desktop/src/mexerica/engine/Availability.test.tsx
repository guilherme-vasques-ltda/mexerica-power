import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { dropDraft, keepDraft } from '../connect-ai/connectAiDraft'

const here = { userId: 'owner', deviceId: 'computer' }

mock.module('../../hooks/useThisComputer', () => ({ useThisComputer: () => here }))
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: here.userId }) }))
mock.module('../../hooks/useLocalRuntimeState', () => ({ useLocalRuntimeState: () => null }))
mock.module('../drive/useDriveEnabled', () => ({ useDriveEnabled: () => true }))
mock.module('../../components/ui/menu', () => ({
  MenuItem: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}))
const { ConnectAiSection } = await import('../connect-ai/ConnectAiSection')
const { useDraftSources } = await import('../chat/useDraftSources')
const { useEngineOffer } = await import('./useEngineOffer')

function Trial() {
  const offer = useEngineOffer()
  const sources = useDraftSources(
    { ref: { current: null }, readText: () => '', syncEmpty: () => {} },
    false,
    'draft',
    'team',
  )

  return (
    <>
      {offer.data && 'Available'}
      {sources.items}
      <ConnectAiSection bare teamId="team" />
    </>
  )
}

test('a server without the capability ignores even a cached local offer', () => {
  const key = queryKeys.engineOffer(here.userId)
  const previous = globalThis.window

  Object.assign(globalThis, { window: { api: { visionProviders: mock() } } })
  queryClient.setQueryData(queryKeys.engineEnabled(here.userId), false)
  queryClient.setQueryData(key, { build: 'test', profiles: [] })
  keepDraft({ selected: 'other', url: '', model: '' })
  try {
    const html = renderToStaticMarkup(<Trial />)

    assert.match(html, /This server is not offering Mexerica Engine for this computer/)
    assert.doesNotMatch(
      html,
      /Available|Analyze an image|Quote a Wiki page|Test key|Protocol|radiogroup/,
    )
  } finally {
    Object.assign(globalThis, { window: previous })
    dropDraft()
    queryClient.clear()
  }
})
