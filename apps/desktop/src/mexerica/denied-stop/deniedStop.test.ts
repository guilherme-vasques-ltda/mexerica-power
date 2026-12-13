import assert from 'node:assert/strict'
import { test } from 'node:test'

import { stoppedAfterDenial } from './deniedStop.ts'

import type { Part, ToolPart } from '../../components/agent/panel/parts.ts'

const tool = (errorText?: string): ToolPart => ({
  type: 'tool',
  toolCallId: 't1',
  toolName: 'execute',
  state: errorText ? 'output-error' : 'output-available',
  ...(errorText ? { errorText } : {}),
})
const text = (value: string): Part => ({ type: 'text', text: value })

test('a turn that ends on a refused tool, with nothing said after, is caught', () => {
  for (const reason of [
    'Permission denied',
    'permission check failed for unsandboxed "ls": user denied permission to run command',
    'Permission request timed out',
  ]) {
    const denied = tool(reason)

    assert.equal(stoppedAfterDenial([text('ok, let me check'), denied]), denied, reason)
    assert.equal(stoppedAfterDenial([denied, text('  \n')]), denied, reason)
  }
})

test('a turn that went on, or ended any other way, is left alone', () => {
  assert.equal(stoppedAfterDenial([tool('Permission denied'), text('That was refused, so…')]), null)
  assert.equal(stoppedAfterDenial([tool('Permission denied'), tool()]), null)
  assert.equal(stoppedAfterDenial([tool('Command failed with exit code 1')]), null)
  // A person's Stop is not a refusal.
  assert.equal(stoppedAfterDenial([tool('Permission request was cancelled')]), null)
  assert.equal(stoppedAfterDenial([tool()]), null)
  assert.equal(stoppedAfterDenial([]), null)
})
