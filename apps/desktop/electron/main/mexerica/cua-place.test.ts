import assert from 'node:assert/strict'
import { test } from 'node:test'

import { CuaPlaces } from './cua-place.ts'

import type { CuaToolResult } from '../local-runtime/cua-host.ts'

const EDITOR = { pid: 7, window_id: 9 }

/** What a look at the window gives, and whether another window opened meanwhile. */
async function answers(read: object, opened = false) {
  let looks = 0
  const reply = (structuredContent: object) => ({ content: [], structuredContent }) as CuaToolResult
  const places = new CuaPlaces({
    look: async (tool) => {
      if (tool === 'get_window_state') return { ...reply({}), ...read } as CuaToolResult
      const more = opened && looks++ > 0

      return reply({ windows: more ? [EDITOR, { pid: 7, window_id: 10 }] : [EDITOR] })
    },
    appOf: async () => null,
    platform: 'win32',
    seen: new Map(),
    batch: {},
  })
  const action = { tool: 'press_key', args: { ...EDITOR, key: 'tab' }, ...EDITOR }

  await places.judge([action])

  return places.answers(action)
}

test('an app answers once its window is read with something in it and no other one opened', async () => {
  const elements = [{ element_token: 's1:1', role: 'AXTextArea' }]

  assert.equal(await answers({ structuredContent: { elements } }), true)
  assert.equal(await answers({ structuredContent: { elements } }, true), false)
  assert.equal(await answers({ structuredContent: { elements: [], truncated: true } }), false)
  assert.equal(await answers({ structuredContent: { elements }, isError: true }), false)
})
