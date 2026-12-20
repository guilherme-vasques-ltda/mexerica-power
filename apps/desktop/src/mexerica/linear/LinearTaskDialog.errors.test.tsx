import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'

import { refuse, render, mockTaskModules } from './linear-task-test-dom'

mockTaskModules(mock)

test('a busy issue keeps the form and lets the person try again', async () => {
  const view = await render({
    confirms: [
      () => {
        throw refuse('linear_task_busy')
      },
    ],
  })

  await view.click('Start task')
  await view.change(view.textarea(), 'Pedido escrito')
  await view.submit()
  const alert = view.doc.querySelector('[role="alert"]')

  assert.match(alert?.textContent ?? '', /already starting/)
  assert.doesNotMatch(view.text(), /linear_task_busy/)
  assert.equal(view.textarea().value, 'Pedido escrito')
  await view.submit()
  assert.equal(view.named('confirm').length, 2)
  assert.deepEqual(view.named('openTask')[0]?.args, ['s1'])
  await view.unmount()
})

for (const code of [
  'linear_task_draft_expired',
  'linear_task_source_changed',
  'linear_task_destination_unavailable',
  'linear_task_already_confirmed',
]) {
  test(`${code} asks for a new check and keeps the request`, async () => {
    const view = await render({
      confirms: [
        () => {
          throw refuse(code)
        },
      ],
    })

    await view.click('Start task')
    await view.change(view.textarea(), 'Meu pedido')
    await view.submit()
    assert.doesNotMatch(view.text(), new RegExp(code))
    assert.ok(view.doc.querySelector('[role="alert"]'))
    await view.click('Check again')
    assert.equal(view.named('preview').length, 2)
    assert.equal(view.textarea().value, 'Meu pedido')
    await view.unmount()
  })
}

test('an issue the account can no longer see stops with a sentence and no retry', async () => {
  const view = await render({
    previews: [
      () => {
        throw refuse('linear_task_issue_unavailable')
      },
    ],
  })

  await view.click('Start task')
  assert.match(view.text(), /This Linear account can no longer see this issue/)
  assert.equal(view.button('Check again'), undefined)
  assert.ok(view.button('Close'))
  await view.unmount()
})

test('an unknown failure never shows the raw message', async () => {
  const view = await render({
    previews: [
      () => {
        throw new Error('Room not found')
      },
    ],
  })

  await view.click('Start task')
  assert.doesNotMatch(view.text(), /Room not found/)
  assert.match(view.text(), /Try again in a moment/)
  await view.unmount()
})
