import assert from 'node:assert/strict'
import test from 'node:test'

import {
  READ_ONLY_TURN_ENV,
  READ_ONLY_TURN_SERVER,
  mexericaWhatsappTurn,
  mexericaWhatsappTurnParams,
  mexericaWhatsappTurnProfile,
} from '../image/mexerica/whatsapp-turn-profile.mjs'

const server = {
  name: READ_ONLY_TURN_SERVER,
  type: 'http',
  url: 'https://backend.example/trigger-read-only-mcp',
  headers: [{ name: 'Authorization', value: 'Bearer read-only' }],
}
const params = (mcpServers = [server]) =>
  mexericaWhatsappTurnParams({
    cwd: '/workspace',
    mcpServers,
    _meta: {
      claudeCode: {
        options: { env: { [READ_ONLY_TURN_ENV]: '1', NUPHOS_TOKEN: 'previous-token' } },
      },
      systemPrompt: { append: 'Read-only context.' },
      workingDirectory: '/some/other/place',
    },
  })

test('the isolated profile strips native tools, hooks, settings and inherited MCP servers', async () => {
  const input = params([server, { ...server, name: 'external' }])
  const options = {
    tools: ['Bash', 'Edit'],
    allowedTools: ['Bash'],
    permissionMode: 'bypassPermissions',
    allowDangerouslySkipPermissions: true,
    persistSession: true,
    settingSources: ['project', 'user'],
    hooks: { PreToolUse: ['a-hook'] },
    mcpServers: { old: { type: 'http' } },
    canUseTool: async () => ({ behavior: 'allow' }),
  }

  mexericaWhatsappTurnProfile(options, input, 'restricted-turn')

  assert.deepEqual(input._meta.claudeCode.options.env, { [READ_ONLY_TURN_ENV]: '1' })
  assert.deepEqual(Object.keys(options.mcpServers), [READ_ONLY_TURN_SERVER])
  assert.deepEqual(options.tools, [])
  assert.deepEqual(options.allowedTools, [])
  assert.deepEqual(options.settingSources, [])
  assert.equal(options.hooks, undefined)
  assert.equal(options.persistSession, false)
  assert.equal(options.allowDangerouslySkipPermissions, false)
  assert.equal(mexericaWhatsappTurn({ sessionId: 'restricted-turn' }), true)
  assert.equal(mexericaWhatsappTurn({ sessionId: 'ordinary-turn' }), false)
  for (const name of [
    'Bash',
    'Edit',
    'Agent',
    'mcp__external__read_conversation',
    `mcp__${READ_ONLY_TURN_SERVER}__update_task`,
  ])
    assert.equal((await options.canUseTool(name)).behavior, 'deny')
  assert.equal(
    (await options.canUseTool(`mcp__${READ_ONLY_TURN_SERVER}__read_conversation`)).behavior,
    'allow',
  )
})

test('the profile refuses a missing server, a resume attempt and an insecure endpoint', () => {
  assert.throws(() => mexericaWhatsappTurnProfile({}, params([]), 'no-server'), /must name/u)
  assert.throws(
    () => mexericaWhatsappTurnProfile({ resume: 'regular' }, params(), 'resume-session'),
    /starts a new session/u,
  )
  assert.throws(
    () =>
      mexericaWhatsappTurnProfile(
        {},
        params([{ ...server, url: 'http://backend.example' }]),
        'insecure-server',
      ),
    /over https/u,
  )
})
