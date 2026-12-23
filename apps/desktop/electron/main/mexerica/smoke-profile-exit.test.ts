import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const exits: number[] = []

mock.module('electron', {
  namedExports: {
    app: {
      isPackaged: true,
      commandLine: { hasSwitch: () => false },
      exit: (code: number) => {
        exits.push(code)
      },
    },
  },
})

test('the installed app exits when the smoke profile it was given does not hold', async () => {
  process.env.NUPHOS_E2E = '1'
  process.env.MEXERICA_SMOKE_HOME = 'relative'
  try {
    const paths = '../app-paths.ts'

    await assert.rejects(import(paths), /Invalid packaged smoke root/u)
    assert.deepEqual(exits, [1])
  } finally {
    delete process.env.NUPHOS_E2E
    delete process.env.MEXERICA_SMOKE_HOME
  }
})
