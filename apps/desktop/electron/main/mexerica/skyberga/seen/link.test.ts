import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fakeMac, fakeSession } from '../fake-mac.ts'
import { desktopRequest } from '../session-link.ts'
import { readWorkSteps } from '../work-step.ts'

const picture = { id: 'a'.repeat(36), image: { data: 'QUJD', width: 10, height: 8 } }
const click = {
  action: 'click_seen',
  picture: picture.id,
  x: 500,
  y: 20,
  sees: 'a pin',
  risky: false,
}

test('the server hears the picture only with the end of the list, and names who will see it', async () => {
  const { controller, owner, steps } = await fakeSession(fakeMac())
  const served: string[] = []
  const teamId = 'team'
  const request = desktopRequest({
    runtime: { controller },
    binding: () => ({ ...owner, teamId }),
    current: () => true,
    steps,
    seen: { serves: (by: string) => served.push(by), picture: () => picture },
    cloudConsent: () => false,
    browserAllowed: () => false,
  } as unknown as Parameters<typeof desktopRequest>[0])
  const begin = (work: string, more: object) =>
    request({
      ...{ owner, teamId, op: 'steps', grant: controller.grant(), turnId: 'turn' },
      ...{ work, asked: 10, steps: [], ...more },
    })

  assert.equal(
    Object.hasOwn((await begin('first', { seer: 'Claude' })) as object, 'picture'),
    false,
  )
  assert.deepEqual(
    ((await request({ owner, teamId, op: 'steps-wait', work: 'first' })) as { picture: unknown })
      .picture,
    { id: picture.id, ...picture.image },
  )
  await begin('second', {})
  await begin('third', { seer: 'bad\nname' })
  assert.deepEqual(served, ['Claude', '', ''])
})

test('a click on the picture is read whole or not at all', () => {
  assert.deepEqual(readWorkSteps([click])?.[0]?.direct, click)
  assert.ok(readWorkSteps([{ action: 'see_window' }]))
  for (const wrong of [
    { x: 1001 },
    { y: 0.5 },
    { picture: 'other' },
    { sees: ' ' },
    { sees: 'a'.repeat(201) },
    { risky: undefined },
    { risky: 'no' },
    { ends: 'send' },
  ])
    assert.equal(readWorkSteps([{ ...click, ...wrong }]), null)
  assert.equal(readWorkSteps([{ action: 'see_window', app: 'Maps' }]), null)
})
