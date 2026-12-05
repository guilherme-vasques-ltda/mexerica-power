// message_react as each runtime reaches it: declared, behind the lean dispatcher, or behind
// Antigravity's one dispatcher tool. The owner's veto holds on every path.
import { describe, expect, test } from 'bun:test'

import { mergeToolHandlers } from '@/lib/claude-code-preview/preview-tool-context'
import { toolModulesForRuntime } from '@/lib/claude-code-preview/preview-tools'
import { DISPATCH_TOOL } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'
import { reactionToolModule } from '@/lib/claude-code-preview/preview-tools/reactions'
import { toolResult } from '@/lib/mcp/protocol'

import { REACTIONS_OFF, REACT_TOOL, withReactionTools } from './tools'

import type { ReactionPreferenceStore } from './preference-store'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const OWNER = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const GUEST = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const ctx = {
  userId: GUEST,
  conversationOwnerUserId: OWNER,
  teamId: 't',
  sessionId: 'bot',
  locale: 'en',
} as PreviewToolContext
const args = { label: 'React', messageId: 'm1', emoji: '👍', action: 'add' }

function setup(prefs: Record<string, boolean>) {
  const store: ReactionPreferenceStore = {
    botReactions: (userId) => Promise.resolve(prefs[userId] !== false),
    setBotReactions: (userId, on) => {
      prefs[userId] = on

      return Promise.resolve()
    },
  }
  const calls: unknown[] = []
  // The real tool's declaration, with a handler that records instead of writing.
  const reactions = {
    ...reactionToolModule(),
    handlers: () => ({
      [REACT_TOOL]: (input: Record<string, unknown>) => {
        calls.push(input)

        return Promise.resolve(toolResult({ added: true, emoji: '👍' }))
      },
    }),
  }
  const deps = { enabled: () => true, store, ownerOf: () => Promise.resolve(OWNER) }

  return { store, calls, modules: () => withReactionTools([reactions], ctx, deps) }
}

async function react(
  runtime: string,
  modules: Awaited<ReturnType<ReturnType<typeof setup>['modules']>>,
) {
  const handlers = mergeToolHandlers(toolModulesForRuntime(modules, runtime), ctx)
  const direct = handlers[REACT_TOOL]

  if (direct) return direct(args)

  const dispatch = handlers[DISPATCH_TOOL]

  return dispatch ? dispatch({ tool: REACT_TOOL, arguments: args }) : 'no such tool'
}

describe.each(['claude-code', 'opencode', 'antigravity'])('message_react on %s', (runtime) => {
  test('reacts while the owner and the person driving the turn have reactions on', async () => {
    const { calls, modules } = setup({})

    expect(await react(runtime, await modules())).toMatchObject({
      structuredContent: { added: true },
    })
    expect(calls).toEqual([args])
  })

  test('is not there when the owner turned them off, whoever drives the turn', async () => {
    const { calls, modules } = setup({ [OWNER]: false })

    const result = await react(runtime, await modules())

    expect(result === 'no such tool' || result.isError === true).toBe(true)
    expect(calls).toEqual([])
  })

  test('refuses once the owner turns them off during the turn', async () => {
    const { calls, modules, store } = setup({})
    const built = await modules()

    await store.setBotReactions(OWNER, false)
    expect(await react(runtime, built)).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: REACTIONS_OFF }],
    })
    expect(calls).toEqual([])
  })
})
