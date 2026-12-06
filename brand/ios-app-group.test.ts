import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const ios = new URL('../apps/ios/', import.meta.url).pathname
const appGroup = 'group.computer.mexerica.appios'

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === 'tests' ? [] : sources(path)
    return /\.(swift|entitlements)$/.test(entry.name) ? [path] : []
  })
}

test('the iOS app and its extensions keep shared data only in the Mexerica app group', () => {
  const groups = new Map<string, string[]>()
  for (const file of sources(ios)) {
    for (const [, group] of readFileSync(file, 'utf8').matchAll(
      /[">]\s*(group\.[A-Za-z0-9-]+\.[A-Za-z0-9.-]+)\s*["<]/g,
    )) {
      groups.set(group, [...(groups.get(group) ?? []), file.slice(ios.length)])
    }
  }
  assert.deepEqual(
    [...groups.keys()],
    [appGroup],
    JSON.stringify(Object.fromEntries(groups), null, 2),
  )
  assert.ok(groups.get(appGroup)?.includes('nuphos-ios/Services/BotShareSuggestions.swift'))
})

test('the iOS app and its extensions share the sign-in only in the Mexerica keychain group', () => {
  const files = ['nuphos-ios', 'NuphosShare', 'NuphosWidgets'].flatMap((target) =>
    readdirSync(join(ios, target))
      .filter((name) => /\.(plist|entitlements)$/.test(name))
      .map((name) => join(ios, target, name)),
  )
  const groups = files.flatMap((file) =>
    [
      ...readFileSync(file, 'utf8').matchAll(
        /\$\(AppIdentifierPrefix\)([A-Za-z0-9.-]+\.shared-auth)/g,
      ),
    ].map(([, group]) => `${file.slice(ios.length)}: ${group}`),
  )
  assert.ok(
    groups.some((entry) => entry.startsWith('NuphosWidgets/')),
    JSON.stringify(groups),
  )
  assert.deepEqual(
    groups.filter((entry) => !entry.endsWith(': computer.mexerica.appios.shared-auth')),
    [],
  )
})
