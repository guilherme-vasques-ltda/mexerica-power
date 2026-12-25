import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { ToolApprovalDetails } from './ToolApprovalDetails'

test('a computer action whose details were withheld shows no raw tool name', () => {
  const withheld = { tool: 'mac_press_key', arguments: '[REDACTED]' }

  assert.equal(renderToStaticMarkup(<ToolApprovalDetails input={withheld} />), '')
  assert.doesNotMatch(
    renderToStaticMarkup(<ToolApprovalDetails description="Send it" input={withheld} />),
    /mac_press_key|REDACTED/u,
  )
})

test('any other call still shows what it was given', () => {
  assert.match(
    renderToStaticMarkup(<ToolApprovalDetails input={{ command: 'rm -rf build' }} />),
    /rm -rf build/u,
  )
})
