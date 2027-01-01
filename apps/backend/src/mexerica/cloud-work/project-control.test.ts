import { expect, test } from 'bun:test'

import { deviceFixture } from './project-control.fixture'
import { controlProjectCloudWork } from './project-control'

test('cannot pause a computer that is still working', async () => {
  const { owner, sessionId, calls, deps } = deviceFixture({ active: true, working: true })

  await expect(controlProjectCloudWork(owner, sessionId, 'sleep', deps)).rejects.toMatchObject({
    code: 'box_busy',
  })
  expect(calls).toEqual([])
})

test('an idle computer can pause, and resumes only when an explicit request has available hours', async () => {
  const idle = deviceFixture({ active: true })

  await controlProjectCloudWork(idle.owner, idle.sessionId, 'sleep', idle.deps)
  expect(idle.calls).toEqual(['sleep'])
  const off = deviceFixture({ active: false, available: false })

  await expect(
    controlProjectCloudWork(off.owner, off.sessionId, 'resume', off.deps),
  ).rejects.toMatchObject({ code: 'box_unavailable' })
  expect(off.calls).toEqual([])
  const restart = deviceFixture({ active: false, available: true })

  await controlProjectCloudWork(restart.owner, restart.sessionId, 'resume', restart.deps)
  expect(restart.calls).toEqual(['resume'])
})

test('does not touch a different work’s destination', async () => {
  const { owner, sessionId, calls, deps } = deviceFixture({ active: true, moved: true })

  await expect(controlProjectCloudWork(owner, sessionId, 'sleep', deps)).rejects.toMatchObject({
    code: 'not_found',
  })
  expect(calls).toEqual([])
})
