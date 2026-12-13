import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { EngineRecovery } from './EngineRecovery'

import type { RuntimeInstance } from '../../types/runtime'

const other = {
  id: 'alternate',
  label: 'Second connection',
  provider: 'opencode',
  kind: 'local',
  status: 'active',
  createdAt: '',
  local: {
    deviceId: 'here',
    deviceLabel: 'Computer',
    ownerUserId: 'owner',
    online: true,
    signedIn: true,
    engine: { origin: 'external', version: '2.0.0' },
  },
} satisfies RuntimeInstance

function render(previous?: RuntimeInstance) {
  return renderToStaticMarkup(
    <EngineRecovery
      teamId="team"
      bot="bot"
      from="lost"
      previous={previous}
      choices={[other]}
      onRecover={async () => assert.fail()}
    />,
  )
}

test('recovery respects the saved connection on another computer until it is unavailable', () => {
  const prior = { ...other, id: 'original', label: 'Original connection' }
  const offline = {
    ...prior,
    local: { ...prior.local, deviceId: 'elsewhere', online: false, signedIn: false },
  }

  assert.doesNotMatch(render(offline), /Second connection/)
  assert.match(render(offline), /Original connection/)
  assert.doesNotMatch(render(prior), /Second connection/)
  assert.doesNotMatch(
    render({ ...prior, local: { ...prior.local, signedIn: null } }),
    /Second connection/,
  )
  assert.doesNotMatch(
    render({ ...prior, local: { ...prior.local, signedIn: false, probeError: 'unavailable' } }),
    /Second connection/,
  )
  assert.match(render({ ...prior, status: 'disabled' }), /Second connection/)
  assert.match(
    render({ ...prior, local: { ...prior.local, signedIn: false } }),
    /Second connection/,
  )
  assert.match(render(), /Second connection/)
  assert.match(render(other), /Second connection/)
})
