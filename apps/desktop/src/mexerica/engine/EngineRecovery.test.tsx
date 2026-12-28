import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { EngineRecovery } from './EngineRecovery'

import type { RuntimeInstance } from '../../types/runtime'

const choice = {
  id: 'alternate',
  label: 'Second connection',
  provider: 'mexerica-engine',
  kind: 'local',
  status: 'active',
  createdAt: '',
  local: {
    deviceId: 'here',
    deviceLabel: 'Computer',
    ownerUserId: 'owner',
    online: true,
    signedIn: true,
    engine: { origin: 'embedded', version: '2.0.0' },
  },
} satisfies RuntimeInstance

function render(row: RuntimeInstance) {
  return renderToStaticMarkup(
    <EngineRecovery
      teamId="team"
      bot="bot"
      from="lost"
      choices={[row]}
      onRecover={async () => assert.fail()}
    />,
  )
}

test('only an engine that is online and signed in is offered', () => {
  assert.match(render(choice), /Second connection/)
  for (const local of [
    { ...choice.local, online: false },
    { ...choice.local, signedIn: false },
    { ...choice.local, signedIn: null },
    { ...choice.local, probeError: 'unavailable' },
  ]) {
    assert.doesNotMatch(render({ ...choice, local }), /Second connection/)
    assert.match(render({ ...choice, local }), /Connect your AI/)
  }
  assert.doesNotMatch(render({ ...choice, status: 'disabled' }), /Second connection/)
})
