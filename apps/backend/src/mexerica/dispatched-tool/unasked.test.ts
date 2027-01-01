import { describe, expect, test } from 'bun:test'

import { WAKING_CHANNEL_TOOLS } from '@/lib/claude-code-preview/unattended-permission'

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
