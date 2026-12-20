import assert from 'node:assert/strict'
import test from 'node:test'

import { entityState } from '../../components/channels/entityRefParts.ts'

import { todoToolRefs } from './todo-tool.ts'

import type { ResolvedEntityRef } from '../../api/entity-ref-types.ts'
import type { ToolPart } from '../../components/agent/panel/parts.ts'

const id = '000000000000000000000001'
const ref = { kind: 'todo', id } as const
const receipt = (output: unknown): ToolPart => ({
  type: 'tool',
  toolName: 'todos',
  toolCallId: 'fixture-todo',
  state: 'output-available',
  output,
})

test('a newer todo receipt expands into entity rows, but an older receipt remains a tool row', () => {
  assert.deepEqual(todoToolRefs(receipt({ todos: [{ id }] })), [])
  assert.deepEqual(todoToolRefs(receipt({ updated: { id, status: 'requires_user_auth' } })), [ref])
  assert.deepEqual(todoToolRefs(receipt({ todos: [{ id, status: 'in_progress' }] })), [])
  assert.deepEqual(
    todoToolRefs(
      receipt({
        todos: [
          { id, status: 'requires_user_auth' },
          { id, status: 'pending' },
        ],
      }),
    ),
    [ref],
  )
  assert.deepEqual(
    todoToolRefs(receipt({ updated: { id: 'unknown', status: 'requires_user_auth' } })),
    [],
  )
})

test('the row shows an explicit login state and still handles the legacy open shape', () => {
  const previous = {
    ...ref,
    accessible: true,
    title: 'Example',
    status: 'open',
    target: {},
  } as const
  const waiting: ResolvedEntityRef = { ...previous, todoStatus: 'requires_user_auth' }

  assert.equal(entityState(waiting).state, 'Needs your sign-in')
  assert.equal(entityState({ ...waiting, todoStatus: 'in_progress' }).state, 'In progress')
  assert.equal(entityState(previous).state, undefined)
  assert.equal(entityState({ ...waiting, status: 'done' }).state, 'Done')
})
