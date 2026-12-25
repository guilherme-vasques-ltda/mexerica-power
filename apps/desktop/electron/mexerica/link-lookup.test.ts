import assert from 'node:assert/strict'
import fs from 'node:fs'
import { registerHooks } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { after, mock, test } from 'node:test'

import yaml from 'js-yaml'

// A link to a team asks each signed-in account for its teams
// (main/account-for-link.ts). This runs that lookup as it ships, with only the
// windows and the network replaced, and looks at what it sends and where.
const A = 'https://a.example.test'
const B = 'https://b.example.test'
const C = 'https://c.example.test:8443'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'link-lookup-'))
const desktopFile = path.join(dir, 'desktop.yaml')

process.env.NUPHOS_CLI_CONFIG = path.join(dir, 'cli.yaml')
process.env.NUPHOS_API_URL = B
// account-for-link.ts is written for the bundler: its imports name no extension.
registerHooks({
  resolve: (specifier, context, next) =>
    /^\.{1,2}\/[^.]+$/u.test(specifier.replace(/^(\.\.\/)+/u, './'))
      ? next(`${specifier}.ts`, context)
      : next(specifier, context),
})
mock.module('electron', {
  namedExports: { app: { getVersion: () => '0.0.0-test' }, shell: { openExternal: () => {} } },
})
mock.module('../main/account-leave.ts', {
  namedExports: {
    mayLeaveAccount: () => Promise.resolve(true),
    nextReload: () => ({ reloaded: Promise.resolve(), cancel: () => {} }),
    reloadWindows: () => {},
  },
})

const asked: { url: string; authorization: string | null }[] = []

mock.method(globalThis, 'fetch', (url: string, init: RequestInit) => {
  asked.push({ url, authorization: new Headers(init.headers).get('authorization') })

  return Promise.resolve(Response.json({ teams: [] }))
})
after(() => fs.rmSync(dir, { recursive: true, force: true }))

const { openInTeamAccount } = await import('../main/account-for-link.ts')

const byUrl = (a: { url: string }, b: { url: string }) => a.url.localeCompare(b.url)

async function lookup(file: object) {
  fs.writeFileSync(desktopFile, yaml.dump(file))
  asked.length = 0
  let opened = 0

  await openInTeamAccount('team-1', () => {
    opened += 1
  })
  assert.equal(opened, 1, 'the link still opens')

  return asked.toSorted(byUrl)
}

test('a link asks each account only on the backend saved with it, never on the one in use', async () => {
  const file = {
    // Active in the file, issued by A; the app is on B.
    api: A,
    token: 'tok-a',
    userInfo: { id: 'u1' },
    accounts: [
      { api: C, token: 'tok-c', userInfo: { id: 'u2' } },
      // Saved with no backend: asked of none.
      { token: 'tok-old', userInfo: { id: 'u3' } },
    ],
  }

  assert.deepEqual(await lookup(file), [
    { url: `${A}/teams`, authorization: 'Bearer tok-a' },
    { url: `${C}/teams`, authorization: 'Bearer tok-c' },
  ])
  assert.deepEqual(yaml.load(fs.readFileSync(desktopFile, 'utf8')), file, 'and writes nothing')
})

test('a link asks nothing when the only sign-in was saved with no backend', async () => {
  const file = { token: 'tok-old', userInfo: { id: 'u3' } }

  assert.deepEqual(await lookup(file), [])
  assert.deepEqual(yaml.load(fs.readFileSync(desktopFile, 'utf8')), file)
})

test('the account the backend in use issued is asked there, with its own token', async () => {
  assert.deepEqual(await lookup({ api: B, token: 'tok-b', userInfo: { id: 'u4' } }), [
    { url: `${B}/teams`, authorization: 'Bearer tok-b' },
  ])
})
