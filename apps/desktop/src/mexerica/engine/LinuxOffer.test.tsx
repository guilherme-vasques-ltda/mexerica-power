import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { dropDraft, keepDraft } from '../connect-ai/connectAiDraft'

const here = { userId: 'owner', deviceId: 'linux' }
const availability = await import('../availability')

mock.module('../availability', () => ({ ...availability, MEXERICA_ENGINE_ENABLED: true }))
mock.module('../../hooks/useThisComputer', () => ({ useThisComputer: () => here }))
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: here.userId }) }))
const local = { ...here, agents: { opencode: {} } }

mock.module('../../hooks/useLocalRuntimeState', () => ({ useLocalRuntimeState: () => local }))
const { ConnectAiSection } = await import('../connect-ai/ConnectAiSection')
const { useEngineOffer } = await import('./useEngineOffer')
const { cardActions } = await import('./cardActions')
const connectScreen = () =>
  renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <ConnectAiSection bare teamId="team" />
    </QueryClientProvider>,
  )

test('unsupported Linux explains why and cannot silently create an OpenCode card', async () => {
  const key = queryKeys.engineOffer(here.userId)

  queryClient.setQueryData(queryKeys.engineEnabled(here.userId), true)
  queryClient.setQueryData(key, 'unsupported-linux')
  keepDraft({ selected: 'mexerica', url: '', model: '' })
  try {
    const html = connectScreen()

    assert.match(html, /glibc 2\.36/)
    assert.match(html, /musl/)
    assert.doesNotMatch(html, /Connect Mexerica AI/)
    let save!: () => Promise<void>

    function Trial() {
      const offer = useEngineOffer()

      assert.equal(offer.data, null)
      save = cardActions({
        here,
        offer,
        teamId: 'team',
        selected: 'other',
        name: 'Demo',
        value: {
          type: 'openai-chat',
          baseUrl: 'https://example.invalid',
          models: ['demo'],
          name: 'Demo',
        },
        setSaving: () => assert.fail('Unexpected attempt to save a new connection'),
        done: () => assert.fail('No connection should have been created'),
      }).save

      return null
    }
    renderToStaticMarkup(<Trial />)
    await save()
  } finally {
    queryClient.clear()
    dropDraft()
  }
})

for (const supported of [undefined, false]) {
  test(`a server with capability ${supported} never offers cached profiles`, () => {
    queryClient.setQueryData(queryKeys.engineEnabled(here.userId), supported)
    queryClient.setQueryData(queryKeys.engineOffer(here.userId), { build: 'test', profiles: [] })
    keepDraft({ selected: 'other', url: '', model: '' })
    try {
      const html = connectScreen()

      assert.match(
        html,
        supported === undefined
          ? /Checking connection…/
          : /This server is not offering Mexerica Engine for this computer/,
      )
      assert.doesNotMatch(html, /API key|Protocol|Test key|Connect Mexerica AI|Install OpenCode/)
    } finally {
      queryClient.clear()
      dropDraft()
    }
  })
}
