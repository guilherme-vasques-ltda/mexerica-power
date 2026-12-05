import assert from 'node:assert/strict'
import test from 'node:test'

import { BRAND_NAME } from './brand.ts'
import {
  cloudSetupHandoffPart,
  cloudSetupInstruction,
  cloudSetupVisibleText,
  readCloudSetupHandoff,
} from './cloud-setup-handoff.ts'

const probe = {
  installed: true,
  command: 'hcloud',
  path: '/usr/local/bin/hcloud',
  version: '3.2.8',
}
const device = { deviceId: 'device-1', label: 'My laptop' }
const handoff = cloudSetupHandoffPart('huawei', 'team-1', probe, device)
const visible = cloudSetupVisibleText('huawei')
const SECRETS = [
  'local_exec',
  'create_connector',
  'team-1',
  'device-1',
  '/usr/local/bin/hcloud',
  'hcloud',
  'mcp__',
  'Nuphos',
]

test('the line the person sees names the brand and carries no tool, id or path', () => {
  assert.ok(visible.includes(BRAND_NAME))
  assert.ok(visible.includes('Huawei Cloud'))
  for (const secret of SECRETS) assert.ok(!visible.includes(secret), secret)
  assert.ok(visible.length < 80)
})

test('the full instruction keeps the tool names, ids and path the bot needs, under the brand', () => {
  const instruction = cloudSetupInstruction(handoff)

  for (const expected of [
    'local_exec',
    'create_connector',
    'team-1',
    'device-1',
    '/usr/local/bin/hcloud',
    '3.2.8',
    'IAM 5.0',
    'the language of the visible user message',
  ])
    assert.ok(instruction.includes(expected), expected)
  assert.ok(!instruction.includes('Nuphos'))
  assert.ok(instruction.includes(BRAND_NAME))
})

test('a damaged handoff is dropped instead of breaking the conversation', () => {
  assert.equal(readCloudSetupHandoff({ type: 'cloud-setup-handoff', provider: 'nope' }), null)
  assert.equal(readCloudSetupHandoff(null), null)
  assert.deepEqual(readCloudSetupHandoff(JSON.parse(JSON.stringify(handoff))), handoff)
})
