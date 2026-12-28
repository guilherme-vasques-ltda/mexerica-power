// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { join } from 'node:path'
import { expect, test } from 'bun:test'

test('the registered Bot tool completes and interrupts real Desktop steps on a simulated Mac', async () => {
  const clock = '../desktop/test-fixtures/clock/jump-clock.bun.mjs'
  const run = Bun.spawn(
    [process.execPath, 'test', '--preload', clock, 'scripts/skyberga/steps-work.test.ts'],
    { cwd: join(import.meta.dir, '../../..'), stdout: 'inherit', stderr: 'inherit' },
  )

  expect(await run.exited).toBe(0)
}, 180_000)
