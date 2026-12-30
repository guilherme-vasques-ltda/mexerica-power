import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { PanelOutputView } from './PanelOutputView'

import type { DashboardPanelOutput } from './schema'

type Scalar = Extract<DashboardPanelOutput, { kind: 'scalar' }>

const render = (comparison: Pick<Scalar, 'deltaPct' | 'betterWhen'>) =>
  renderToStaticMarkup(
    <PanelOutputView
      output={{ kind: 'scalar', title: 'Orders', value: 27, unit: 'count', ...comparison }}
    />,
  )

test('columns from older snapshots use a signed, neutral delta in both directions', () => {
  assert.match(render({ deltaPct: 8 }), /text-tertiary.*\+8\.0%/u)
  assert.match(render({ deltaPct: -8 }), /text-tertiary.*−8\.0%/u)
})

test('a signed change is labeled according to the configured direction', () => {
  assert.match(render({ deltaPct: 8, betterWhen: 'higher' }), /text-status-success.*Improved/u)
  assert.match(render({ deltaPct: -8, betterWhen: 'higher' }), /text-status-warning.*Worsened/u)
  assert.match(render({ deltaPct: -8, betterWhen: 'lower' }), /text-status-success.*Improved/u)
  assert.match(render({ deltaPct: 8, betterWhen: 'lower' }), /text-status-warning.*Worsened/u)
})

test('an unchanged value has a neutral label and an absent comparison adds no delta', () => {
  assert.match(render({ deltaPct: 0, betterWhen: 'higher' }), /text-tertiary.*0\.0%.*No change/u)
  const unavailable = render({ betterWhen: 'lower' })

  assert.match(unavailable, />27</u)
  assert.doesNotMatch(unavailable, /<bdi>|No change|Improved|Worsened/u)
})
