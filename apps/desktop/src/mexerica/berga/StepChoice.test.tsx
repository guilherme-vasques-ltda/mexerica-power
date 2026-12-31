// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { parseTower } from './parse-tower'
import { StepChoice } from './StepChoice'

const render = (route: unknown) => {
  const [request] = parseTower({
    items: [],
    requests: [{ id: 'r1', status: 'running', steps: [{ title: 'A', status: 'running', route }] }],
  }).requests

  return renderToStaticMarkup(<StepChoice step={request!.steps[0]!} />)
}

test('one line says which AI, why, how much was used and who shares the limit', () => {
  const choice = { machine: 'Mac', model: 'sonnet', why: 'rule', usedPercent: 42 }
  const html = render({ reason: 'server text', choice: { ...choice, sharedWith: ['Mini'] } })

  expect(html).toContain(
    'AI: Mac (sonnet), by this Agent’s rule · 42% of the limit used at the start · limit shared with Mini',
  )
  expect(html).not.toContain('server text')
  expect(html.match(/<p/gu)).toHaveLength(1)
})

test('no reading is said, a replacement names the first, and an older server keeps its text', () => {
  const choice = { machine: 'Mini', why: 'fallback', insteadOf: 'Mac' }

  expect(render({ reason: 'x', choice })).toContain(
    'because Mac was not available · limit usage not reported',
  )
  expect(render({ reason: 'server text' })).toContain('server text')
  expect(render(undefined)).toBe('')
})
