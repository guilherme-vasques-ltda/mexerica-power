import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, mock, test } from 'node:test'

const directory = mkdtempSync(join(tmpdir(), 'mexerica-clock-'))
const sent: unknown[][] = []

mock.module('electron', {
  namedExports: {
    app: { getPath: () => directory, getSystemLocale: () => 'pt-BR' },
    BrowserWindow: {
      getAllWindows: () => [
        {
          isDestroyed: () => false,
          webContents: { send: (...args: unknown[]) => sent.push(args) },
        },
      ],
    },
    systemPreferences: { getUserDefault: () => false },
  },
})
const { clockChannels, clockSettings, gnomeHourCycle, windowsHourCycle } =
  await import('./clock-format.ts')

after(() => rmSync(directory, { recursive: true, force: true }))

test('OS parsing reads the explicit clock and rejects unknown formats', () => {
  assert.equal(windowsHourCycle('sShortTime    REG_SZ    HH:mm'), 'h23')
  assert.equal(windowsHourCycle("sShortTime    REG_SZ    'H' h:mm tt"), 'h12')
  assert.equal(windowsHourCycle('sShortTime    REG_SZ    mm'), undefined)
  assert.equal(gnomeHourCycle("'12h'"), 'h12')
  assert.equal(gnomeHourCycle("'24h'"), 'h23')
  assert.equal(gnomeHourCycle('error'), undefined)
})

test('corrupt storage defaults to System, only valid choices are written and broadcast', async () => {
  const file = join(directory, 'clock-format.json')

  writeFileSync(file, '{')
  assert.equal((await clockSettings()).format, 'system')
  assert.throws(() => clockChannels['mexerica:clock:set'](null, { format: '12h' }))
  assert.equal(readFileSync(file, 'utf8'), '{')
  assert.deepEqual(sent, [])

  clockChannels['mexerica:clock:set'](null, '12h')
  assert.equal(JSON.parse(readFileSync(file, 'utf8')), '12h')
  assert.equal((await clockSettings()).format, '12h')
  assert.deepEqual(sent, [['mexerica:clock:changed', '12h']])

  rmSync(directory, { recursive: true, force: true })
  assert.throws(() => clockChannels['mexerica:clock:set'](null, '24h'))
  assert.equal((await clockSettings()).format, '12h')
  assert.equal(sent.length, 1)
})
