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

type Installed = typeof installed

function apps(
  platform: NodeJS.Platform = 'darwin',
  protectedApps: string[] = [],
  disk: Installed = installed,
  shown: Record<string, string> = {},
) {
  const runs: [string, readonly string[]][] = []
  const quick = createQuickApps({
    platform,
    protectedApps: () => protectedApps,
    folders: Object.keys(disk),
    list: async (folder) => Object.keys(disk[folder] ?? {}),
    run: async (file, args) => {
      runs.push([file, args])
      if (file === '/usr/bin/osascript' && !args[4]?.startsWith('/')) {
        for (const [folder, entries] of Object.entries(disk))
          for (const [entry, id] of Object.entries(entries))
            if (id === args[4]) return JSON.stringify([`${folder}/${entry}`, shown[entry] ?? entry])

        return 'null'
      }
      if (file === '/usr/bin/osascript')
        return JSON.stringify(
          args.slice(4).map((path) => {
            const entry = path.split('/').at(-1) ?? ''

            return shown[entry] ?? entry
          }),
        )
      if (file !== '/usr/bin/plutil' || args[1] !== 'CFBundleIdentifier') return ''
      const plist = String(args.at(-1))
      const id = Object.entries(disk)
        .flatMap(([root, entries]) =>
          Object.entries(entries).map(([entry, bundle]) => [`${root}/${entry}/`, bundle]),
        )
        .find(([prefix]) => plist.startsWith(prefix ?? ''))?.[1]

      return `${id ?? ''}\n`
    },
  })

  return { quick, runs }
}

/** The one app a name stands for: these names never fit two. */
async function only(quick: ReturnType<typeof createQuickApps>, name: string) {
  const app = await quick.resolve(name)

  if (app === 'ambiguous') assert.fail(name + ' fits two apps')

  return app
}

/** A Mac in Portuguese: English file names on the disk, Portuguese names on the screen. */
const mac: Installed = {
  '/Applications': {
    'Google Chrome.app': 'com.google.Chrome',
    'Google Chrome Canary.app': 'com.google.Chrome.canary',
    '\u200eWhatsApp.app': 'net.whatsapp.WhatsApp',
    'Notes Pro.app': 'com.example.notes',
  },
  '/System/Applications': {
    'Notes.app': 'com.apple.Notes',
    'Calendar.app': 'com.apple.iCal',
    'Music.app': 'com.apple.Music',
    'Passwords.app': 'com.apple.Passwords',
    'Weather.app': 'com.apple.weather',
  },
}
const portuguese = {
  'Notes.app': 'Notas',
  'Calendar.app': 'Calendário.app',
  'Music.app': 'Música',
  'Passwords.app': 'Senhas',
  'Weather.app': 'Tempo',
}

test('finds an app by the name on the screen, by nickname and without accents', async () => {
  const { quick, runs } = apps('darwin', [], mac, portuguese)

  for (const [name, bundleId] of [
    ['notas', 'com.apple.Notes'],
    ['Notes', 'com.apple.Notes'],
    ['calendario', 'com.apple.iCal'],
    ['Calendário', 'com.apple.iCal'],
    ['Calenda\u0301rio', 'com.apple.iCal'],
    ['tempo', 'com.apple.weather'],
    ['Chrome', 'com.google.Chrome'],
    ['google chrome', 'com.google.Chrome'],
    ['whatsapp', 'net.whatsapp.WhatsApp'],
    ['Whats App', 'net.whatsapp.WhatsApp'],
    ['zap', 'net.whatsapp.WhatsApp'],
  ] as const) {
    assert.equal((await only(quick, name))?.bundleId, bundleId, name)
  }
  assert.equal((await only(quick, 'senhas'))?.sensitive, true)
  assert.equal(await quick.resolve('Chrome Beta'), null)
  assert.equal(
    runs.filter(
      ([file, args]) => file === '/usr/bin/osascript' && args[3]?.includes('displayNameAtPath'),
    ).length,
    1,
  )
})

test('Portuguese names still work on a Mac in English or when macOS does not answer', async () => {
  const { quick } = apps('darwin', [], mac)

  for (const [name, bundleId] of [
    ['notas', 'com.apple.Notes'],
    ['calendário', 'com.apple.iCal'],
    ['Chrome', 'com.google.Chrome'],
  ] as const) {
    assert.equal((await only(quick, name))?.bundleId, bundleId, name)
  }
})

test('two different apps with the wanted name are never guessed; the same app twice is one', async () => {
  const twice = {
    ...mac,
    '/Users/fixture/Applications': { 'Google Chrome.app': 'com.google.Chrome' },
  }
  const clash = { ...mac, '/Users/fixture/Applications': { 'Notas.app': 'com.example.notas' } }
  const same = apps('darwin', [], twice, portuguese).quick

  assert.equal((await only(same, 'Chrome'))?.bundleId, 'com.google.Chrome')
  assert.equal(await apps('darwin', [], clash, portuguese).quick.resolve('notas'), 'ambiguous')
  // A nickname never competes with an app that has the name itself.
  const named = apps('darwin', [], clash).quick

  assert.equal((await only(named, 'notas'))?.bundleId, 'com.example.notas')
})

test('an installed app whose identity cannot be read is never taken for a missing one', async () => {
  assert.equal(await apps().quick.resolve('Broken'), 'ambiguous')
})

test('a bank known only by its name on the screen is protected even when macOS does not list names', async () => {
  const quick = createQuickApps({
    platform: 'darwin',
    protectedApps: () => [],
    folders: ['/Applications'],
    list: async () => ['Money.app'],
    run: async (file, args) => {
      if (file !== '/usr/bin/plutil') throw new Error('timed out')

      if (args[1] === 'CFBundleDisplayName') return 'Nubank\n'

      return args[1] === 'CFBundleIdentifier' ? 'com.example.money\n' : ''
    },
  })

  assert.equal((await only(quick, 'Money'))?.sensitive, true)
})

test('without any name on the screen, only a protected app or one from Apple is told for sure', async () => {
  const ids: Record<string, string> = {
    Money: 'com.example.money',
    Nubank: 'com.example.bank',
    Safari: 'com.apple.Safari',
    Mexerica: 'computer.mexerica.desktop',
  }
  const quick = createQuickApps({
    platform: 'darwin',
    protectedApps: () => [],
    folders: ['/Applications'],
    list: async () => Object.keys(ids).map((name) => name + '.app'),
    run: async (file, args) => {
      if (file !== '/usr/bin/plutil' || args[1] !== 'CFBundleIdentifier')
        throw new Error('timed out')

      return ids[String(args.at(-1)).split('/')[2]?.replace('.app', '') ?? ''] ?? ''
    },
  })

  assert.equal(await quick.resolve('Money'), 'ambiguous')
  assert.equal((await only(quick, 'Nubank'))?.sensitive, true)
  assert.equal((await only(quick, 'Mexerica'))?.ownApp, true)
  assert.equal((await only(quick, 'Safari'))?.bundleId, 'com.apple.Safari')
})

test('the name on the screen comes along when it differs, and a bank is known by its file name too', async () => {
  const { quick } = apps('darwin', [], installed, {
    'Notes Pro.app': 'Anotações',
    'Nubank.app': 'Money',
  })

  assert.equal((await only(quick, 'Notes Pro'))?.shown, 'Anotações')
  assert.equal((await only(quick, 'Safari'))?.shown, undefined)
  const bank = await only(quick, 'Money')

  assert.deepEqual([bank?.shown, bank?.sensitive], ['Money', true])
})

test('a renamed app is still known by the name it says of itself', async () => {
  const renamed = (declared: string) =>
    createQuickApps({
      platform: 'darwin',
      protectedApps: () => [],
      folders: ['/Applications'],
      list: async () => ['Money.app'],
      run: async (file, args) => {
        if (file === '/usr/bin/osascript') return '["Money"]'

        if (args[1] === 'CFBundleDisplayName') return declared

        return args[1] === 'CFBundleIdentifier' ? 'com.example.money' : ''
      },
    })

  assert.equal((await only(renamed('Nubank'), 'Money'))?.sensitive, true)
  assert.equal((await only(renamed('PayPal'), 'Money'))?.declared, 'PayPal')
  assert.equal((await only(renamed('Money'), 'Money'))?.declared, undefined)
})

test('a hidden bundle name never chooses the app and is read again to protect the chosen app', async () => {
  const disk: Record<string, string> = {
    'Google Chrome.app': 'com.example.browser',
    'Tabs.app': 'com.example.tabs',
    'Word Processor.app': 'com.example.editor',
    'Draft.app': 'com.example.draft',
    'Planner.app': 'com.example.calendar',
    'Journal.app': 'com.example.diary',
  }
  const names: Record<string, string> = {
    'Tabs.app': 'Chrome',
    'Draft.app': 'Editor',
    'Planner.app': 'Unseen',
    'Journal.app': 'Unseen',
  }
  const catalogue: string[] = []
  const quick = createQuickApps({
    platform: 'darwin',
    protectedApps: () => [],
    folders: ['/Applications'],
    list: async () => Object.keys(disk),
    run: async (file, args) => {
      const entries = args.slice(4).map((path) => path.split('/')[2] ?? '')

      if (file === '/usr/bin/osascript') {
        catalogue.push(args[3] ?? '')

        return JSON.stringify(
          entries.map((entry) => (entry === 'Word Processor.app' ? 'Editor' : entry)),
        )
      }
      const entry = String(args.at(-1)).split('/')[2] ?? ''

      if (args[1] === 'CFBundleIdentifier') return disk[entry] ?? ''

      return args[1] === 'CFBundleName' ? (names[entry] ?? '') : ''
    },
  })

  assert.equal((await only(quick, 'Chrome'))?.bundleId, 'com.example.browser')
  assert.equal((await only(quick, 'Editor'))?.bundleId, 'com.example.editor')
  assert.equal(await quick.resolve('Unseen'), null)
  assert.equal((await only(quick, 'Journal'))?.bundleId, 'com.example.diary')
  assert.equal((await only(quick, 'Planner'))?.sensitive, false)
  names['Planner.app'] = 'Nubank'
  assert.equal((await only(quick, 'Planner'))?.sensitive, true)
  assert.equal(await quick.resolve('Nubank'), null)
  assert.equal(catalogue.length, 1)
  assert.equal(catalogue[0]?.includes('CFBundleName'), false)
})

test('the bundle found by macOS is accepted with an alternate layout, never with a different id', async () => {
  const known = 'com.example.imported'
  const path = '/Applications/Imported.app'
  const application = (actual: string, hasRootInfo: boolean) =>
    createQuickApps({
      platform: 'darwin',
      protectedApps: () => [],
      run: async (file, args) => {
        if (file === '/usr/bin/osascript')
          return JSON.stringify(args[4] === known ? [path, 'Imported'] : ['', '', ''])
        if (args.at(-1) !== `${path}/Info.plist` || !hasRootInfo) return ''

        return args[1] === 'CFBundleIdentifier' ? actual : ''
      },
    }).resolveBundle(known)

  const found = await application(known, true)

  assert.ok(found && found !== 'ambiguous')
  assert.equal(found.bundleId, known)
  assert.equal(await application('com.example.other', true), 'ambiguous')
  assert.deepEqual(await application('', false), found)
})

test('a protected app is recognized by its name on the screen too', async () => {
  const { quick } = apps('darwin', ['tempo'], mac, portuguese)

  assert.equal((await only(quick, 'weather'))?.sensitive, true)
})

test('resolves an installed app by exact name, ignoring case and accents, without a shell', async () => {
  const { quick, runs } = apps()

  assert.deepEqual(await quick.resolve('safari'), {
    name: 'Safari',
    bundleId: 'com.apple.Safari',
    sensitive: false,
    ownApp: false,
  })
  assert.equal((await only(quick, 'musica nova'))?.bundleId, 'com.example.music')
  assert.equal((await only(quick, 'Safari.app'))?.bundleId, 'com.apple.Safari')
  const metadata = runs.filter(
    ([file, args]) =>
      file === '/usr/bin/plutil' && args.at(-1) === '/Applications/Safari.app/Contents/Info.plist',
  )

  assert.deepEqual(
    new Set(metadata.map(([, args]) => args[1])),
    new Set(['CFBundleIdentifier', 'CFBundleDisplayName', 'CFBundleName']),
  )
})

test('returns nothing for unknown apps, partial names, unsafe text or a malformed bundle id', async () => {
  const { quick, runs } = apps()

  for (const name of ['Chrome', 'Saf', 'Notes', 'Safari; rm -rf ~', '$(reboot)', '../Safari']) {
    assert.equal(await quick.resolve(name), null, name)
  }
  assert.ok(
    runs.every(
      ([file, args]) =>
        file === '/usr/bin/plutil' ||
        (file === '/usr/bin/osascript' && args.slice(4).every((path) => path.startsWith('/'))),
    ),
  )
  assert.equal(
    runs.some(([, args]) => args.some((arg) => /Chrome|rm -rf|reboot|\.\./.test(arg))),
    false,
  )
})

test('marks password managers, banks, protected apps and Mexerica itself', async () => {
  const { quick } = apps('darwin', ['com.example.notes'])

  assert.equal((await only(quick, 'Passwords'))?.sensitive, true)
  assert.equal((await only(quick, 'Nubank'))?.sensitive, true)
  assert.equal((await only(quick, 'Notes Pro'))?.sensitive, true)
  assert.equal((await only(quick, 'Mexerica'))?.ownApp, true)
  assert.equal((await only(quick, 'Safari'))?.sensitive, false)
})

test('opens only a safe app by bundle id and only on macOS', async () => {
  const { quick, runs } = apps()
  const safari = await only(quick, 'Safari')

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

test('an app still starting when the wait ends is open; a refusal from macOS is a failure', async () => {
  const safari = { name: 'Safari', bundleId: 'com.apple.Safari', sensitive: false, ownApp: false }
  const opening = (cause: { killed: boolean }) =>
    createQuickApps({
      platform: 'darwin',
      protectedApps: () => [],
      run: async () => {
        throw new Error('App helper failed', { cause })
      },
    }).open(safari)

  await opening({ killed: true })
  await assert.rejects(opening({ killed: false }), /App helper failed/)
})

test('Live names an app by bundle id, keeps protection and checks it is running without a shell', async () => {
  const { quick, runs } = apps('darwin', ['com.example.notes'])
  const byId = async (id: string) => {
    const app = await quick.resolveBundle(id)

    return app === 'ambiguous' ? assert.fail(id) : app
  }
  const safari = await byId('com.apple.Safari')

  assert.deepEqual(safari, {
    name: 'Safari',
    bundleId: 'com.apple.Safari',
    sensitive: false,
    ownApp: false,
  })
  assert.equal((await byId('computer.mexerica.desktop'))?.ownApp, true)
  assert.equal((await byId('com.apple.Passwords'))?.sensitive, true)
  assert.equal((await byId('com.example.notes'))?.sensitive, true)
  assert.equal(await byId('com.example.missing'), null)
  const before = runs.length

  for (const id of ['Safari', '-rf; echo', 'com.apple Safari', ''])
    assert.equal(await byId(id), null, id)
  assert.equal(await apps('linux').quick.resolveBundle('com.apple.Safari'), null)
  assert.equal(runs.length, before)
  assert.equal(await quick.running(safari!), false)
  assert.deepEqual(runs.at(-1), ['/usr/bin/lsappinfo', ['find', 'bundleid=com.apple.Safari']])
})

test('an app named by bundle id is held to the same names as one asked for by name', async () => {
  const money = (path: string, shown: string, declared = '') =>
    createQuickApps({
      platform: 'darwin',
      protectedApps: () => [],
      run: async (file, args) => {
        if (file === '/usr/bin/osascript') return JSON.stringify([path, shown])
        if (args[1] === 'CFBundleDisplayName') return declared

        return args[1] === 'CFBundleIdentifier' ? 'com.example.money' : ''
      },
    }).resolveBundle('com.example.money')
  const sensitive = async (app: ReturnType<typeof money>) => {
    const found = await app

    return found !== 'ambiguous' && found?.sensitive
  }

  assert.equal(await sensitive(money('/Applications/Money.app', 'Money')), false)
  assert.equal(await sensitive(money('/Applications/Nubank.app', 'Money')), true)
  assert.equal(await sensitive(money('/Applications/Money.app', 'Nubank')), true)
  assert.equal(await sensitive(money('/Applications/Money.app', 'Money', 'Nubank')), true)
})

test('a bundle id macOS does not answer for is only taken when the id itself is known', async () => {
  for (const answer of [new Error('timed out'), '', '["/Applications/Money.app"]', '["", null]']) {
    const quick = createQuickApps({
      platform: 'darwin',
      protectedApps: () => ['com.example.mine'],
      run: async () => {
        if (answer instanceof Error) throw answer

        return answer
      },
    })
    const known = async (id: string) => {
      const app = await quick.resolveBundle(id)

      return app === 'ambiguous' ? app : app && [app.sensitive, app.ownApp]
    }

    assert.equal(await known('com.example.money'), 'ambiguous')
    assert.deepEqual(await known('com.example.mine'), [true, false])
    assert.deepEqual(await known('computer.mexerica.desktop'), [false, true])
    assert.deepEqual(await known('com.apple.Safari'), [false, false])
  }
})
