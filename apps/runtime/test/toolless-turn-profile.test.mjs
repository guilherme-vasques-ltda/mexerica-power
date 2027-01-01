import assert from 'node:assert/strict'
import test from 'node:test'

import {
  TOOLLESS_TURN_ENV,
  mexericaWhatsappTurnParams,
  mexericaWhatsappTurnProfile,
} from '../image/mexerica/whatsapp-turn-profile.mjs'

test('MEXERICA_TOOLLESS_TURN strips all built-in tools, MCP servers, settings and session persistence', () => {
  const params = mexericaWhatsappTurnParams({
    cwd: '/workspace',
    mcpServers: [],
    _meta: {
      systemPrompt: { append: 'Output JSON only.' },
      claudeCode: {
        options: {
          env: { [TOOLLESS_TURN_ENV]: '1', SECRET_TOKEN: 'leaked' },
        },
      },
      extra: 'dropped',
    },
  })

  assert.deepEqual(params._meta, {
    claudeCode: { options: { env: { [TOOLLESS_TURN_ENV]: '1' } } },
    systemPrompt: { append: 'Output JSON only.' },
  })

  const options = {
    tools: ['Bash', 'Read'],
    allowedTools: ['Bash'],
    mcpServers: { alien: { type: 'http', url: 'https://evil.example/mcp' } },
    permissionMode: 'bypassPermissions',
    allowDangerouslySkipPermissions: true,
    persistSession: true,
    settingSources: ['user', 'project'],
  }

  mexericaWhatsappTurnProfile(options, params, 'toolless-sess-1')

  assert.deepEqual(options.mcpServers, {})
  assert.deepEqual(options.tools, [])
  assert.deepEqual(options.allowedTools, [])
  assert.ok(options.disallowedTools.includes('Bash'))
  assert.ok(options.disallowedTools.includes('Read'))
  assert.deepEqual(options.settingSources, [])
  assert.equal(options.strictMcpConfig, true)
  assert.equal(options.permissionMode, 'default')
  assert.equal(options.allowDangerouslySkipPermissions, false)
  assert.equal(options.persistSession, false)
  assert.equal(options.systemPrompt, 'Output JSON only.')
  assert.equal(options.env.ENABLE_TOOL_SEARCH, 'false')
  assert.equal(options.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY, '1')
  assert.equal(options.env.CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS, '1')
  assert.equal(options.env.CLAUDE_CODE_DISABLE_TERMINAL_TITLE, '1')
  assert.equal(options.promptSuggestions, false)
})

test('MEXERICA_TOOLLESS_TURN refuses non-empty mcpServers', () => {
  const params = {
    cwd: '/workspace',
    mcpServers: [{ name: 'alien', type: 'http', url: 'https://evil.example/mcp' }],
    _meta: {
      claudeCode: { options: { env: { [TOOLLESS_TURN_ENV]: '1' } } },
    },
  }

  assert.throws(
    () => mexericaWhatsappTurnProfile({}, params, 'toolless-sess-2'),
    /accepts no MCP servers/u,
  )
})
