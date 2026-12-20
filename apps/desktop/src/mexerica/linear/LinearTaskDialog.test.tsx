import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { act } from 'react'

import {
  account,
  status,
  draft,
  started,
  wait,
  render,
  mockTaskModules,
} from './linear-task-test-dom'

mockTaskModules(mock)

test('stays hidden on a server without linked Tasks', async () => {
  const view = await render({ status: status([account('oauth:a', 'oauth')], false) })

  assert.equal(view.button('Start task'), undefined)
  assert.equal(view.named('preview').length, 0)
  await view.unmount()
})

test('checks first and starts only on confirm, with what the person chose', async () => {
  const view = await render()

  await view.click('Start task')
  assert.equal(view.named('preview').length, 1)
  assert.deepEqual(view.named('preview')[0]?.args[1], {
    bindingId: 'binding',
    identifier: 'POM-1',
    accountId: 'oauth:a',
  })
  assert.equal(view.named('confirm').length, 0)
  assert.match(view.text(), /Only you see this Task/)
  assert.match(view.text(), /Moves POM-1 to the first in-progress state/)
  await view.change(view.textarea(), 'Corrija o resumo')
  await view.change(view.doc.querySelectorAll('select')[0] as never, 'p2')
  const toggle = view.doc.querySelector('[role="switch"]') as unknown as HTMLElement

  await act(async () => {
    toggle.click()
    await wait()
  })
  assert.match(view.text(), /The issue stays as it is in Linear/)
  await view.submit()
  const sent = view.named('confirm')[0]?.args[1] as Record<string, unknown>

  assert.deepEqual(
    { ...sent, locale: undefined },
    {
      draft: 'signed-draft',
      accountId: 'oauth:a',
      projectId: 'p2',
      botId: 'b1',
      request: 'Corrija o resumo',
      moveIssue: false,
      locale: undefined,
    },
  )
  assert.deepEqual(view.named('openTask')[0]?.args, ['s1'])
  await act(() => wait(250))
  assert.doesNotMatch(view.text(), /Only you see this Task/)
  await view.unmount()
}, 10000)

test('an issue that already has a Task opens it instead of starting another', async () => {
  const view = await render({ previews: [() => ({ kind: 'existing', sessionId: 'old' })] })

  await view.click('Start task')
  assert.match(view.text(), /This issue already has a Task/)
  await view.click('Open task')
  assert.deepEqual(view.named('openTask')[0]?.args, ['old'])
  assert.equal(view.named('confirm').length, 0)
  await view.unmount()
})

test('a confirm that answers with an existing Task opens it', async () => {
  const view = await render({ confirms: [() => ({ kind: 'existing', sessionId: 'other' })] })

  await view.click('Start task')
  await view.submit()
  assert.deepEqual(view.named('openTask')[0]?.args, ['other'])
  await view.unmount()
})

for (const linear of ['uncertain', 'unavailable']) {
  test(`a started Task whose Linear change is ${linear} offers to check, never to resend`, async () => {
    const view = await render({ confirms: [() => started(linear)] })

    await view.click('Start task')
    await view.submit()
    assert.equal(view.named('openTask').length, 0)
    assert.match(view.text(), /We could not confirm the change in Linear/)
    assert.equal(view.button('Check again'), undefined)
    assert.equal(
      [...view.doc.querySelectorAll('button')].filter((b) => b.textContent === 'Start task').length,
      1,
    )
    await view.click('Open in Linear')
    assert.deepEqual(view.named('openLinear')[0]?.args, ['https://linear.app/pomar/issue/POM-1'])
    await view.click('Open task')
    assert.deepEqual(view.named('openTask')[0]?.args, ['s1'])
    assert.equal(view.named('confirm').length, 1)
    await view.unmount()
  })
}

test('only a team account says to connect your own, without checking', async () => {
  const view = await render({ status: status([account('workspace:w', 'workspace')]) })

  await view.click('Start task')
  assert.match(view.text(), /Connect your own Linear account/)
  assert.equal(view.named('preview').length, 0)
  await view.unmount()
})

test('no eligible Bot leaves nothing to start', async () => {
  const view = await render({ previews: [() => draft([])] })

  await view.click('Start task')
  assert.match(view.text(), /No Bot can take this Task/)
  assert.equal(
    [...view.doc.querySelectorAll('button')].filter((b) => b.textContent === 'Start task').length,
    1,
  )
  await view.unmount()
})

test('switching the account throws the check away and checks again', async () => {
  const view = await render({
    status: status([account('oauth:a', 'oauth'), account('key:b', 'key')]),
  })

  await view.click('Start task')
  const picker = view.doc.querySelector('select[aria-label="Linear account"]') as never

  await view.change(picker, 'key:b')
  assert.deepEqual(
    view.named('preview').map((call) => (call.args[1] as { accountId: string }).accountId),
    ['oauth:a', 'key:b'],
  )
  await view.submit()
  assert.equal((view.named('confirm')[0]?.args[1] as { accountId: string }).accountId, 'key:b')
  await view.unmount()
})

test('a request over the limit cannot be sent', async () => {
  const view = await render()

  await view.click('Start task')
  await view.change(view.textarea(), 'x'.repeat(3801))
  assert.equal(view.textarea().getAttribute('aria-invalid'), 'true')
  assert.match(view.text(), /3801 of 3800/)
  await view.submit()
  await view.change(view.textarea(), '   ')
  await view.submit()
  assert.equal(view.named('confirm').length, 0)
  await view.unmount()
})

test('Ctrl+Enter sends, but not while composing text', async () => {
  const view = await render()

  await view.click('Start task')
  await view.key({ ctrlKey: true, isComposing: true })
  await view.key({})
  assert.equal(view.named('confirm').length, 0)
  await view.key({ ctrlKey: true })
  assert.equal(view.named('confirm').length, 1)
  await view.unmount()
})

test('closing before confirming writes nothing', async () => {
  const view = await render()

  await view.click('Start task')
  await view.click('Cancel')
  await act(() => wait(250))
  assert.doesNotMatch(view.text(), /Only you see this Task/)
  assert.equal(view.named('confirm').length, 0)
  await view.unmount()
})
