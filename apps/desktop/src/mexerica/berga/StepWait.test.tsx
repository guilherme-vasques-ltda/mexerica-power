import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { parseTower } from './parse-tower'
import { StepWait } from './StepWait'

test('wait label resolves backward links using only steps visible in the request', () => {
  const render = (blockedBy: unknown, status = 'running') => {
    const steps = [
      { index: 0, title: 'Prices', status: 'running' },
      { index: 1, title: 'Stock', status: 'waiting' },
      { index: 2, title: 'Page', status: 'pending', blockedBy },
    ]
    const [request] = parseTower({ items: [], requests: [{ id: 'r1', status, steps }] }).requests

    return renderToStaticMarkup(<StepWait step={request!.steps[2]!} steps={request!.steps} />)
  }

  expect(render([0, 1])).toContain('Waiting for Prices and 1 more')
  expect(render([1, 1])).toContain('Waiting for step Stock')
  expect(render([2, -1, 17, 0.5, '0'])).toBe('')
  expect(render([0], 'failed')).toBe('')
  expect(render(undefined)).toBe('')
})

test('a prerequisite asking for attention remains visible', () => {
  const steps = [
    { index: 0, botId: 'a', title: 'Prices', status: 'attention' },
    { index: 1, botId: 'b', title: 'Page', status: 'pending', blockedBy: [0] },
  ]

  expect(renderToStaticMarkup(<StepWait step={steps[1]!} steps={steps} />)).toContain(
    'Waiting for step Prices',
  )
})
