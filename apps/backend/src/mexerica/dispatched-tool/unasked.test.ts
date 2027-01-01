import { describe, expect, test } from 'bun:test'

import { approvedFirst } from '@/lib/claude-code-preview/preview-tools/local-cua-approval'
import { WAKING_CHANNEL_TOOLS } from '@/lib/claude-code-preview/unattended-permission'
import { toolResult } from '@/lib/mcp/protocol'
import {
  commandApproval,
  gateComputerTools,
  UNATTENDED_REFUSAL,
} from '@/mexerica/computer-access/command-approval'

import { piAsks } from '../../../../runtime/image/mexerica/pi-approvals.mjs'

import { PI_UNASKED, runsUnasked } from './unasked'

const through = (name: string | null, input: unknown = {}) => ({ name, input, dispatched: true })

describe('a dispatched call that runs without a card', () => {
  test('on Pi, what Pi never asks about when it is declared on its own, and nothing else', () => {
    for (const name of [...PI_UNASKED, 'save_memory', 'create_thread', 'read_conversation'])
      expect({ name, asks: !runsUnasked(through(name), 'pi', false) }).toEqual({
        name,
        asks: piAsks(`mcp__nuphos_tools__${name}`, {}, '/'),
      })
    expect(runsUnasked(through('nuphos_tool', { tool: 'save_memory' }), 'pi', false)).toBe(true)
  })

  test('in an automatic turn on Pi, the same but for the channels', () => {
    for (const name of PI_UNASKED)
      expect({ name, unasked: runsUnasked(through(name), 'pi', true) }).toEqual({
        name,
        unasked: !WAKING_CHANNEL_TOOLS.has(name),
      })
  })

  // Were Pi counted among the runtimes that ask, nobody would ask about these at all.
  test('on Pi, the computer tools let through here ask by themselves', () => {
    const turn = { userId: 'u1', teamId: 't1', sessionId: 's1', locale: 'en' }
    const own = () => Promise.resolve(toolResult({}))
    const names = ['local_browser', 'local_cua']
    const tools = approvedFirst(
      {
        definitions: names.map((name) => ({ name })),
        handlers: () => ({ local_browser: own, local_cua: own }),
      },
      names,
    ).handlers({ ...turn, agentRuntime: 'pi' })

    for (const name of names)
      expect({ name, unasked: PI_UNASKED.has(name), asks: tools[name] !== own }).toEqual({
        name,
        unasked: true,
        asks: true,
      })
    expect(PI_UNASKED.has('local_exec')).toBe(true)
    expect(commandApproval({ ...turn, origin: 'trigger' }, 'pi')).toBeDefined()
  })

  test('a Vault item on Pi opens in an automatic turn only by a yes in the owner’s chat', async () => {
    const turn = { userId: 'u1', teamId: 't1', sessionId: 's1', origin: 'trigger' as const }
    const open = async (ownChat: boolean, answer: 'approved' | 'rejected', fullAccess = false) => {
      const seen: string[] = []
      const { vault_get: vault } = gateComputerTools(
        { vault_get: { execute: async () => seen.push('opened') } },
        () => [{ deviceId: 'mac', label: 'Mac', ownerUserId: 'u1' }],
        commandApproval(turn, 'pi', {
          bypass: async () => fullAccess,
          ownerBotChat: async () => (ownChat ? {} : null),
          ask: async (_ctx, card) => {
            seen.push(card.protectedCard ? 'vault card' : 'card')

            return answer
          },
        }),
      ) as unknown as Record<string, { execute: (input: object, options: object) => unknown }>
      const result = await vault!.execute({ owner: 'u1', item: 'key' }, {})

      return { seen, result }
    }

    expect(PI_UNASKED.has('vault_get')).toBe(true)
    expect(await open(false, 'approved')).toEqual({
      seen: [],
      result: { error: UNATTENDED_REFUSAL },
    })
    expect((await open(true, 'rejected')).seen).toEqual(['vault card'])
    expect((await open(true, 'approved')).seen).toEqual(['vault card', 'opened'])
    expect((await open(false, 'rejected', true)).seen).toEqual(['opened'])
  })

  test('on any other runtime, none', () => {
    for (const provider of ['opencode', 'codex', 'claude-code', 'antigravity', undefined])
      for (const name of ['nuphos_tool', 'local_exec'])
        expect(runsUnasked(through(name), provider, false)).toBe(false)
  })

  test('never one whose tool is unknown, nor a direct one', () => {
    expect(runsUnasked(through('nuphos_tool:unresolved'), 'pi', false)).toBe(false)
    expect(runsUnasked(through(null), 'pi', false)).toBe(false)
    expect(runsUnasked({ ...through('local_exec'), dispatched: false }, 'pi', false)).toBe(false)
    expect(
      runsUnasked(through('nuphos_tool', { tool: 'nuphos_tool', arguments: {} }), 'pi', false),
    ).toBe(false)
  })
})
