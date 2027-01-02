import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import type { TestContext } from 'node:test'

import { probeEnv } from '../../mexerica/engine-probe.ts'
import { forgetWindowsStorePackages } from '../local-runtime/agent-cli-apps.ts'
import { findAgentCli, locateAgentCli, storeCli } from '../local-runtime/agent-cli-find.ts'

import { reserveEngine } from './engine/external.ts'

/** A Windows profile on this machine's disk, with the platform faked to match. */
function windows(t: TestContext) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'mexerica-win-managers-'))
  const home = path.join(root, 'Users', 'ana')
  const appData = path.join(home, 'AppData', 'Roaming')
  const local = path.join(home, 'AppData', 'Local')
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!

  Object.defineProperty(process, 'platform', { value: 'win32' })
  t.after(() => {
    Object.defineProperty(process, 'platform', platform)
    rmSync(root, { recursive: true, force: true })
  })
  const env: NodeJS.ProcessEnv = {
    USERPROFILE: home,
    APPDATA: appData,
    LOCALAPPDATA: local,
    PATH: '',
  }

  return { root, home, appData, local, env }
}

function put(file: string, text = '') {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text, { mode: 0o755 })

  return file
}

/** npm's shim around a package's Node script. */
const scriptShim = '"%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n'
const CLAUDE_EXE = ['node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe']
const exeShim = (up: string) => `"%dp0%\\${up}${CLAUDE_EXE.slice(1).join('\\')}"   %*\r\n`

/** A script CLI that npm installed into a Node folder, beside its node.exe. */
function npmInNode(dir: string) {
  put(path.join(dir, 'node.exe'))

  return put(path.join(dir, 'codex.cmd'), scriptShim)
}

describe('Windows version managers', () => {
  test('fnm: the default Node comes first, then the newest', (t) => {
    const { appData, env } = windows(t)
    const versions = path.join(appData, 'fnm', 'node-versions')

    assert.equal(findAgentCli('codex', env), null)
    npmInNode(path.join(versions, 'v18.20.4', 'installation'))
    const newest = npmInNode(path.join(versions, 'v22.11.0', 'installation'))

    assert.equal(findAgentCli('codex', env), newest)
    const byDefault = npmInNode(path.join(appData, 'fnm', 'aliases', 'default'))

    assert.equal(findAgentCli('codex', env), byDefault)
  })

  test("fnm: its old folder and the person's own FNM_DIR", (t) => {
    const { home, env } = windows(t)
    const old = npmInNode(path.join(home, '.fnm', 'node-versions', 'v20.0.0', 'installation'))

    assert.equal(findAgentCli('codex', env), old)
    const custom = path.join(home, 'tools', 'fnm')
    const own = npmInNode(path.join(custom, 'node-versions', 'v20.0.0', 'installation'))

    assert.equal(findAgentCli('codex', { ...env, FNM_DIR: custom }), own)
  })

  test('nvm-windows: its current and former folders, newest Node first', (t) => {
    const { appData, local, env } = windows(t)
    const former = npmInNode(path.join(appData, 'nvm', 'v18.20.4'))

    assert.equal(findAgentCli('codex', env), former)
    npmInNode(path.join(local, 'nvm', 'v9.9.9'))
    const current = npmInNode(path.join(local, 'nvm', 'v22.11.0'))

    assert.equal(findAgentCli('codex', env), current)
  })

  test('mise: Node globals and npm tools in its installs, never its shims', (t) => {
    const { local, env } = windows(t)
    const installs = path.join(local, 'mise', 'installs')

    // A shim picks the version from the folder it runs in, which is the project's.
    put(path.join(local, 'mise', 'shims', 'claude.cmd'), '@mise x -- claude %*\r\n')
    put(path.join(local, 'mise', 'shims', 'claude.exe'))
    assert.equal(findAgentCli('claude-code', env), null)

    const tool = path.join(installs, 'npm-anthropic-ai-claude-code', '2.1.300')
    const bin = path.join(tool, 'node_modules', '.bin')
    const exe = put(path.join(tool, ...CLAUDE_EXE))

    put(path.join(bin, 'claude.cmd'), exeShim('..\\'))
    assert.equal(findAgentCli('claude-code', env), exe)

    const node = npmInNode(path.join(installs, 'node', '22.11.0'))

    assert.equal(findAgentCli('codex', env), node)
  })

  test("Scoop: its shims, its Node's globals and the person's own SCOOP", (t) => {
    const { home, env } = windows(t)
    const bin = path.join(home, 'scoop', 'apps', 'nodejs-lts', 'current', 'bin')
    const exe = put(path.join(bin, ...CLAUDE_EXE))

    put(path.join(bin, 'claude.cmd'), exeShim('node_modules\\'))
    assert.equal(findAgentCli('claude-code', env), exe)
    const shim = put(path.join(home, 'scoop', 'shims', 'claude.exe'))

    assert.equal(findAgentCli('claude-code', env), shim)
    const custom = put(path.join(home, 'apps', 'scoop', 'shims', 'claude.exe'))

    assert.equal(
      findAgentCli('claude-code', { ...env, SCOOP: path.join(home, 'apps', 'scoop') }),
      custom,
    )
  })

  test('a folder outside the profile, or a relative one, is not searched', (t) => {
    const { root, env } = windows(t)
    const shared = path.join(root, 'shared')

    put(path.join(shared, 'shims', 'claude.exe'))
    put(path.join(shared, 'installs', 'claude', '1.0.0', 'claude.exe'))
    npmInNode(path.join(shared, 'node-versions', 'v22.11.0', 'installation'))
    npmInNode(path.join(shared, 'v22.11.0'))
    const outside = {
      ...env,
      SCOOP: shared,
      MISE_DATA_DIR: shared,
      FNM_DIR: shared,
      NVM_HOME: shared,
    }

    assert.equal(findAgentCli('claude-code', outside), null)
    assert.equal(findAgentCli('codex', outside), null)
    const relative = path.relative(process.cwd(), shared)

    assert.equal(findAgentCli('claude-code', { ...env, SCOOP: relative }), null)
    assert.equal(findAgentCli('codex', { ...env, NVM_HOME: relative }), null)
  })

  test('a script shim without its own node.exe is left alone', (t) => {
    const { local, env } = windows(t)
    const dir = path.join(local, 'mise', 'installs', 'npm-openai-codex', '1.0.0')

    // It would run whatever `node` is found first, the project's folder included.
    put(path.join(dir, 'codex.cmd'), scriptShim)
    assert.equal(findAgentCli('codex', env), null)
  })

  test('a copy that was already found stays the one used', async (t) => {
    const { home, appData, env } = windows(t)
    const managed = npmInNode(
      path.join(appData, 'fnm', 'node-versions', 'v22.11.0', 'installation'),
    )
    const stored = put(path.join(home, 'store', 'codex.exe'))

    t.after(() => delete storeCli.codex)
    storeCli.codex = stored
    assert.equal(findAgentCli('codex', env), stored)
    const npm = put(path.join(appData, 'npm', 'codex.cmd'), scriptShim)

    assert.equal(findAgentCli('codex', env), npm)
    rmSync(npm)
    delete storeCli.codex
    assert.equal(await locateAgentCli('codex', env), managed)
  })

  test(
    "the ChatGPT app's Codex still comes before a version manager's",
    // Fakes PowerShell with a shell script.
    { skip: process.platform === 'win32' },
    async (t) => {
      const { root, appData, env } = windows(t)
      const app = path.join(root, 'WindowsApps', 'OpenAI.Codex')
      const codex = put(path.join(app, 'codex.exe'))
      const before = process.env.SystemRoot

      npmInNode(path.join(appData, 'fnm', 'aliases', 'default'))
      put(
        path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        `#!/bin/sh\necho 'OpenAI.Codex|${app}'\n`,
      )
      process.env.SystemRoot = root
      forgetWindowsStorePackages()
      t.after(() => {
        if (before === undefined) delete process.env.SystemRoot
        else process.env.SystemRoot = before
        delete storeCli.codex
        forgetWindowsStorePackages()
      })

      assert.equal(await locateAgentCli('codex', env), codex)
    },
  )

  test('a shim that cannot be verified leaves the search empty, without an error', (t) => {
    const { root, local, env } = windows(t)
    const tool = path.join(local, 'mise', 'installs', 'npm-opencode-ai', '1.0.0')

    // With the app's own engine reserved, as the app has it.
    reserveEngine(path.join(root, 'app'))
    put(path.join(tool, 'node_modules', '.bin', 'opencode.cmd'), '"%dp0%\\..\\opencode.js" %*\r\n')
    assert.equal(findAgentCli('opencode', env), null)
  })

  test('the look without asking keeps where each manager was moved to', () => {
    const moved = { FNM_DIR: 'a', NVM_HOME: 'b', Scoop: 'c', MISE_DATA_DIR: 'd' }
    const kept = probeEnv({ ...moved, GITHUB_TOKEN: 'x' }, 'win32')

    assert.deepEqual(kept, { ...moved, Path: '' })
  })
})
