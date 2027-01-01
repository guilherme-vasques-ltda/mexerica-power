import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { ColumnSteps } from './ColumnSteps'

test('shows the dependency and unconfirmed recovery in the new Berga screen', () => {
  const html = renderToStaticMarkup(
    <ColumnSteps
      names={new Map()}
      steps={[
        { index: 0, botId: 'a', title: 'Prices', status: 'attention', recoveryAttempted: true },
        { index: 1, botId: 'b', title: 'Page', status: 'pending', blockedBy: [0] },
      ]}
    />,
  )

  expect(html).toContain('Waiting for step Prices')
  expect(html).toContain('data-request-step="0"')
  expect(html).toContain('Automatic recovery started. Work resumption is unconfirmed.')
})

test('shows an agent response when the server confirms retry output', () => {
  const html = renderToStaticMarkup(
    <ColumnSteps
      names={new Map()}
      steps={[
        {
          index: 0,
          botId: 'a',
          title: 'Prices',
          status: 'running',
          recoveryAttempted: true,
          recoveryResponded: true,
        },
      ]}
    />,
  )

  expect(html).toContain('Agent responded to the automatic recovery.')
  expect(html).not.toContain('Work resumption is unconfirmed.')
})
