import assert from 'node:assert/strict'
import test from 'node:test'

import {
  nuphosAskForPieces,
  nuphosPostDraft,
  patchClaudePostDraft,
} from '../image/claude-agent-acp/post-draft.mjs'

const NAME = 'mcp__nuphos-tools__channel_post'

/** Feeds `json` in pieces of `size`, 10 ms apart, and returns every draft sent. */
function drafts(json, size, name = NAME) {
  const stream = { id: 'call', name, partialJson: '' }
  const sent = []

  for (let at = 0, now = 1_000; at < json.length; at += size, now += 10) {
    stream.partialJson += json.slice(at, at + size)
    const update = nuphosPostDraft(stream, now)

    if (update) sent.push(update._meta['ai.mexerica/postDraft'])
  }

  return sent
}

test('a post arrives piece by piece, whole and in order, however its JSON is cut', () => {
  const text = 'Olá "você"\n\\ \u0001 ```js\nlet a = "\\n"\n``` 😀 fim '
  const plain = JSON.stringify({ label: 'Diz "oi"', channelId: 'chat', text, replyTo: 'x' })
  const escaped = plain.replace(
    /[^\x20-\x7e]/g,
    (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`,
  )

  for (const json of [plain, escaped])
    for (let size = 1; size <= json.length; size += 1) {
      const sent = drafts(json, size)
      let shown = ''

      for (const draft of sent) {
        assert.equal(draft.at, shown.length)
        assert.equal(draft.channelId, 'chat')
        assert.ok(draft.text.isWellFormed())
        shown += draft.text
      }
      assert.equal(shown, text)
      assert.deepEqual(
        sent.map((draft) => draft.done === true),
        sent.map((_, i) => i === sent.length - 1),
      )
    }
})

test('at most one piece goes out every 100 ms', () => {
  const sent = drafts(JSON.stringify({ channelId: 'chat', text: 'x'.repeat(1_000) }), 1)

  assert.ok(sent.length <= 103, `${sent.length}`)
})

test('another tool, or a post whose chat is not known before its words, sends nothing', () => {
  assert.deepEqual(drafts(JSON.stringify({ channelId: 'c', text: 'a' }), 1, 'Bash'), [])
  assert.deepEqual(drafts(JSON.stringify({ text: 'a', channelId: 'c' }), 1), [])
  assert.deepEqual(drafts(JSON.stringify({ channelId: 'c', files: ['a'], text: 'a' }), 1), [])
})

const PIECES = 'CLAUDE_CODE_ENABLE_FINE_GRAINED_TOOL_STREAMING'
const asked = (env, ...settings) => {
  const own = { ...env }

  nuphosAskForPieces(own, ...settings)

  return own[PIECES]
}

test('pieces are asked of the API of Anthropic itself, by key or by subscription', () => {
  assert.equal(asked({}), '1')
  assert.equal(asked({ CLAUDE_CODE_OAUTH_TOKEN: 't' }, {}, undefined), '1')
  assert.equal(asked({ ANTHROPIC_BASE_URL: 'https://api.anthropic.com/' }), '1')
  assert.equal(asked({ CLAUDE_CODE_USE_BEDROCK: '0' }), '1')
})

test('anywhere else, and where the person chose, nothing changes', () => {
  const other = { ANTHROPIC_BASE_URL: 'http://127.0.0.1:9/claude' }

  assert.equal(asked(other), undefined)
  assert.equal(asked({}, { env: other }), undefined)
  assert.equal(asked({}, {}, { env: other }), undefined)
  assert.equal(asked({ ANTHROPIC_BASE_URL: 'https://api.anthropic.com.example.org' }), undefined)
  assert.equal(asked({ ANTHROPIC_BASE_URL: 'not an address' }), undefined)
  for (const cloud of ['BEDROCK', 'VERTEX', 'FOUNDRY', 'MANTLE'])
    assert.equal(asked({}, { env: { [`CLAUDE_CODE_USE_${cloud}`]: '1' } }), undefined)
  assert.equal(asked({}, {}, 'settings.json'), undefined)
  assert.equal(asked({ [PIECES]: '0' }), '0')
})

test('an adapter that changed fails the build', () => {
  const reader = 'export function streamEventToAcpNotifications('
  const env = '        const providerCacheKey = providerCacheKeyFor(env);\n'

  assert.ok(patchClaudePostDraft(reader + env))
  assert.throws(() => patchClaudePostDraft(env), /stream event reader/)
  assert.throws(() => patchClaudePostDraft(reader), /query environment/)
  assert.throws(() => patchClaudePostDraft(reader + reader + env), /stream event reader/)
})
