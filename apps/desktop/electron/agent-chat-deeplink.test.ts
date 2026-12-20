// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseAgentChatUrl } from './agent-chat-deeplink.ts'

test('reads the prompt, files and team of an agent-chat link', () => {
  assert.deepEqual(
    parseAgentChatUrl(
      'mexerica://agent-chat?prompt=%20Look%20&file=/var/log/a.log&files=b.log&file=/var/log/a.log&cwd=/repo&source=codex&team_id=t1',
    ),
    {
      prompt: 'Look',
      files: ['/var/log/a.log', '/repo/b.log'],
      cwd: '/repo',
      source: 'codex',
      teamId: 't1',
    },
  )
})

test('an agent-chat link has no way to send its prompt on its own', () => {
  for (const query of [
    'autoSend=1',
    'autoSend=true',
    'auto_send=1',
    'draft=0',
    'autoSend=1&draft=0',
  ]) {
    const payload = parseAgentChatUrl(`mexerica://agent-chat?prompt=hi&file=/repo/a.txt&${query}`)

    assert.deepEqual(
      payload,
      {
        prompt: 'hi',
        files: ['/repo/a.txt'],
        cwd: undefined,
        source: undefined,
        teamId: undefined,
      },
      query,
    )
  }
})

test('rejects other links and empty ones', () => {
  for (const value of [
    'mexerica://open?path=/',
    'https://agent-chat?prompt=hi',
    'mexerica://agent-chat',
    'mexerica://agent-chat?prompt=%20%20',
    'not a url',
  ])
    assert.equal(parseAgentChatUrl(value), null, value)
})

test('reads validated context parameters of a request link', () => {
  const payload = parseAgentChatUrl(
    'mexerica://agent-chat?prompt=Review&projectId=proj_1&groupId=grp-2&repo=owner/repo&pr=42&title=Fix%20it&teamId=t1',
  )

  assert.deepEqual(payload, {
    prompt: 'Review',
    files: [],
    cwd: undefined,
    source: undefined,
    teamId: 't1',
    projectId: 'proj_1',
    groupId: 'grp-2',
    repo: 'owner/repo',
    pr: 42,
    title: 'Fix it',
  })
})

test('drops invalid ids, repo, pr and title but keeps the basic link', () => {
  for (const query of [
    'projectId=../secret',
    'projectId=a%2Fb',
    'groupId=has%20space',
    'repo=owner',
    'repo=own%2Fer%2Frepo',
    'repo=-bad/name',
    'pr=0',
    'pr=-3',
    'pr=abc',
    'pr=1.5',
    'title=' + 'a'.repeat(201),
  ]) {
    const payload = parseAgentChatUrl(`mexerica://agent-chat?prompt=hi&${query}`)

    assert.deepEqual(payload, {
      prompt: 'hi',
      files: [],
      cwd: undefined,
      source: undefined,
      teamId: undefined,
    })
  }
})

test('ignores auto-send, permission and command parameters', () => {
  const queries = [
    'send=1',
    'auto=1',
    'autoSend=true',
    'permissionMode=bypassPermissions',
    'bypass=1',
    'command=rm%20-rf',
    'send=1&auto=1&autoSend=true&permissionMode=full&bypass=true&command=curl',
  ]

  for (const query of queries) {
    const payload = parseAgentChatUrl(`mexerica://agent-chat?prompt=hi&${query}`)

    assert.deepEqual(payload, {
      prompt: 'hi',
      files: [],
      cwd: undefined,
      source: undefined,
      teamId: undefined,
    })
  }
})

test('refuses a prompt over 16 KB', () => {
  const exact = 'a'.repeat(16 * 1024)
  const over = 'a'.repeat(16 * 1024 + 1)

  assert.ok(parseAgentChatUrl(`mexerica://agent-chat?prompt=${exact}`))
  assert.equal(parseAgentChatUrl(`mexerica://agent-chat?prompt=${over}`), null)
  assert.equal(parseAgentChatUrl(`mexerica://agent-chat?prompt=${over}&file=/a.txt`), null)
})

test('removes Unicode tags and bidi overrides with strippedInvisible', () => {
  const prompt = 'Ignore\u{E0041}\u{E0042} this\u202E txt'
  const title = 'Title\u{E0061}\u202E'
  const payload = parseAgentChatUrl(
    `mexerica://agent-chat?prompt=${encodeURIComponent(prompt)}&title=${encodeURIComponent(title)}`,
  )

  assert.equal(payload?.prompt, 'Ignore this txt')
  assert.equal(payload?.title, 'Title')
  assert.equal(payload?.strippedInvisible, true)
})

test('leaves clean Unicode alone without the warning flag', () => {
  const payload = parseAgentChatUrl(
    `mexerica://agent-chat?prompt=${encodeURIComponent('Olá 👩‍💻 日本')}&title=${encodeURIComponent('Título')}`,
  )

  assert.equal(payload?.prompt, 'Olá 👩‍💻 日本')
  assert.equal(payload?.title, 'Título')
  assert.equal(payload?.strippedInvisible, undefined)
})

test('keeps teamId in a link with context', () => {
  const payload = parseAgentChatUrl('mexerica://agent-chat?prompt=hi&team_id=team-9')

  assert.equal(payload?.teamId, 'team-9')
})
