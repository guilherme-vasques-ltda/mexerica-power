// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { createQuickApps } from './quick-app.ts'

const installed: Record<string, Record<string, string>> = {
  '/Applications': {
    'Safari.app': 'com.apple.Safari',
    'Música Nova.app': 'com.example.music',
    'Nubank.app': 'com.example.money',
    'Mexerica.app': 'computer.mexerica.desktop',
    'Notes Pro.app': 'com.example.notes',
    'Broken.app': '-rf; echo',
  },
  '/System/Applications': { 'Passwords.app': 'com.apple.Passwords' },
}

function apps(platform: NodeJS.Platform = 'darwin', protectedApps: string[] = []) {
  const runs: [string, readonly string[]][] = []
  const quick = createQuickApps({
    platform,
    protectedApps: () => protectedApps,
    folders: Object.keys(installed),
    list: async (folder) => Object.keys(installed[folder] ?? {}),
    run: async (file, args) => {
      runs.push([file, args])
      if (file !== '/usr/bin/plutil') return ''
      const plist = String(args.at(-1))
      const id = Object.entries(installed)
        .flatMap(([root, entries]) =>
          Object.entries(entries).map(([entry, bundle]) => [`${root}/${entry}/`, bundle]),
        )
        .find(([prefix]) => plist.startsWith(prefix ?? ''))?.[1]

      return `${id ?? ''}\n`
    },
  })

  return { quick, runs }
}

test('resolves an installed app by exact name, ignoring case and accents, without a shell', async () => {
  const { quick, runs } = apps()

  assert.deepEqual(await quick.resolve('safari'), {
    name: 'Safari',
    bundleId: 'com.apple.Safari',
    sensitive: false,
    ownApp: false,
  })
  assert.equal((await quick.resolve('musica nova'))?.bundleId, 'com.example.music')
  assert.equal((await quick.resolve('Safari.app'))?.bundleId, 'com.apple.Safari')
  assert.deepEqual(runs[0], [
    '/usr/bin/plutil',
    [
      '-extract',
      'CFBundleIdentifier',
      'raw',
      '-o',
      '-',
      '/Applications/Safari.app/Contents/Info.plist',
    ],
  ])
})

test('returns nothing for unknown apps, partial names, unsafe text or a malformed bundle id', async () => {
  const { quick, runs } = apps()

  for (const name of [
    'Chrome',
    'Saf',
    'Notes',
    'Safari; rm -rf ~',
    '$(reboot)',
    '../Safari',
    'Broken',
  ]) {
    assert.equal(await quick.resolve(name), null, name)
  }
  assert.ok(runs.every(([file]) => file === '/usr/bin/plutil'))
})

test('marks password managers, banks, protected apps and Mexerica itself', async () => {
  const { quick } = apps('darwin', ['com.example.notes'])

  assert.equal((await quick.resolve('Passwords'))?.sensitive, true)
  assert.equal((await quick.resolve('Nubank'))?.sensitive, true)
  assert.equal((await quick.resolve('Notes Pro'))?.sensitive, true)
  assert.equal((await quick.resolve('Mexerica'))?.ownApp, true)
  assert.equal((await quick.resolve('Safari'))?.sensitive, false)
})

test('opens only a safe app by bundle id and only on macOS', async () => {
  const { quick, runs } = apps()
  const safari = await quick.resolve('Safari')

  assert.ok(safari)

  await quick.open(safari)
  assert.deepEqual(runs.at(-1), ['/usr/bin/open', ['-b', 'com.apple.Safari']])
  const count = runs.length

  await assert.rejects(quick.open({ ...safari, sensitive: true }))
  await assert.rejects(quick.open({ ...safari, ownApp: true }))
  await assert.rejects(quick.open({ ...safari, bundleId: '-a Terminal' }))
  assert.equal(runs.length, count)

  const other = apps('win32')

  assert.equal(await other.quick.resolve('Safari'), null)
  await assert.rejects(other.quick.open(safari))
  assert.equal(other.runs.length, 0)
})

test('Live names an app by bundle id, keeps protection and checks it is running without a shell', async () => {
  const { quick, runs } = apps('darwin', ['com.example.notes'])

  assert.deepEqual(quick.resolveBundle('com.apple.Safari'), {
    name: 'com.apple.Safari',
    bundleId: 'com.apple.Safari',
    sensitive: false,
    ownApp: false,
  })
  assert.equal(quick.resolveBundle('computer.mexerica.desktop')?.ownApp, true)
  assert.equal(quick.resolveBundle('com.apple.Passwords')?.sensitive, true)
  assert.equal(quick.resolveBundle('com.example.notes')?.sensitive, true)
  for (const id of ['Safari', '-rf; echo', 'com.apple Safari', ''])
    assert.equal(quick.resolveBundle(id), null, id)
  assert.equal(apps('linux').quick.resolveBundle('com.apple.Safari'), null)
  const safari = quick.resolveBundle('com.apple.Safari')!

  assert.equal(await quick.running(safari), false)
  assert.deepEqual(runs.at(-1), ['/usr/bin/lsappinfo', ['find', 'bundleid=com.apple.Safari']])
})
