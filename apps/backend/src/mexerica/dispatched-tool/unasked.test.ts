import { describe, expect, test } from 'bun:test'

import { piAsks } from '../../../../runtime/image/mexerica/pi-approvals.mjs'

import { PI_UNASKED, runsUnasked } from './unasked'

const through = (name: string | null, input: unknown = {}) => ({ name, input, dispatched: true })

describe('a dispatched call that runs without a card', () => {
  test('on Pi, what Pi never asks about when it is declared on its own, and nothing else', () => {
    for (const name of [...PI_UNASKED, 'save_memory', 'create_thread', 'read_conversation'])
      expect({ name, asks: !runsUnasked(through(name), 'pi') }).toEqual({
        name,
        asks: piAsks(`mcp__nuphos_tools__${name}`, {}, '/'),
      })
    expect(runsUnasked(through('nuphos_tool', { tool: 'save_memory' }), 'pi')).toBe(true)
  })

  test('on any other runtime, none', () => {
    for (const provider of ['opencode', 'codex', 'claude-code', 'antigravity', undefined])
      for (const name of ['nuphos_tool', 'local_exec'])
        expect(runsUnasked(through(name), provider)).toBe(false)
  })

  test('never one whose tool is unknown, a direct one, or one after outside data', () => {
    expect(runsUnasked(through('nuphos_tool:unresolved'), 'pi')).toBe(false)
    expect(runsUnasked(through(null), 'pi')).toBe(false)
    expect(runsUnasked({ ...through('local_exec'), dispatched: false }, 'pi')).toBe(false)
    expect(runsUnasked(through('nuphos_tool', { tool: 'nuphos_tool', arguments: {} }), 'pi')).toBe(
      false,
    )
    expect(runsUnasked(through('local_exec'), 'pi', true)).toBe(false)
  })
})
