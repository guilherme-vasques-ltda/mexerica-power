import { expect, mock, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { parseTower } from '../berga/parse-tower'

mock.module('../../components/agent/AgentAvatar', () => ({ AgentAvatar: () => null }))

const { DelegationCard } = await import('./DelegationCard')

test('shows dependencies and an unconfirmed recovery on the corresponding parts', () => {
  const [request] = parseTower({
    items: [],
    requests: [
      {
        id: 'r',
        status: 'running',
        steps: [
          { index: 0, botId: 'a', title: 'Prices', status: 'running', recoveryAttempted: true },
          { index: 1, botId: 'b', title: 'Page', status: 'pending', blockedBy: [0] },
        ],
      },
    ],
  }).requests
  const html = renderToStaticMarkup(<DelegationCard request={request!} botName={() => undefined} />)

  expect(html).toContain('Waiting for step Prices')
  expect(html).not.toContain('Running')
  expect(html).toContain('Unconfirmed')
  expect(html).toContain('data-request-step="0"')
  expect(html).toContain('Automatic recovery started. Work resumption is unconfirmed.')
  expect(
    parseTower({ items: [], requests: [{ id: 'old', steps: [{ status: 'running' }] }] })
      .requests[0]!.steps[0]!.recoveryAttempted,
  ).toBeUndefined()
})
