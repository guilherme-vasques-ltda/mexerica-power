// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { appLink } from '../../../../backend/src/mexerica/app-link.ts'
import { parseAgentChatUrl } from '../../../electron/agent-chat-deeplink.ts'

import { buildPromptLink, MAX_PROMPT_LINK_PROMPT_CHARS } from './buildPromptLink.ts'

test('builds a public link and parses back to the same request', () => {
  const link = buildPromptLink({
    prompt: 'Fix the login page',
    files: ['/repo/a.ts'],
    cwd: '/repo',
    source: 'github',
    teamId: 'team-1',
    projectId: 'project_1',
    groupId: 'group-2',
    repo: 'owner/repo',
    pr: 12,
    title: 'Login fix',
  })

  assert.ok(link?.startsWith(`${appLink('agent-chat')}?`))
  assert.deepEqual(parseAgentChatUrl(link ?? ''), {
    prompt: 'Fix the login page',
    files: ['/repo/a.ts'],
    cwd: '/repo',
    source: 'github',
    teamId: 'team-1',
    projectId: 'project_1',
    groupId: 'group-2',
    repo: 'owner/repo',
    pr: 12,
    title: 'Login fix',
  })
})

test('refuses an empty prompt or one over 16 KB', () => {
  assert.equal(buildPromptLink({ prompt: '   ' }), null)
  assert.equal(buildPromptLink({ prompt: 'a'.repeat(MAX_PROMPT_LINK_PROMPT_CHARS + 1) }), null)
  assert.ok(buildPromptLink({ prompt: 'a'.repeat(MAX_PROMPT_LINK_PROMPT_CHARS) }))
})

test('refuses a title over 200 characters', () => {
  assert.equal(buildPromptLink({ prompt: 'hi', title: 'a'.repeat(201) }), null)
  assert.ok(buildPromptLink({ prompt: 'hi', title: 'a'.repeat(200) }))
})

test('the built link never carries auto-send or permission parameters', () => {
  const link = buildPromptLink({ prompt: 'hi' }) ?? ''
  const url = new URL(link)

  assert.equal(url.protocol, new URL(appLink('agent-chat')).protocol)
  for (const key of ['send', 'auto', 'autoSend', 'permissionMode', 'bypass', 'command'])
    assert.equal(url.searchParams.has(key), false)
})
