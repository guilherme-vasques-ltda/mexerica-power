import './test-enabled.ts'

import assert from 'node:assert/strict'
import * as childProcess from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { mock, test } from 'node:test'

type Call = { file: string; args: string[]; env: NodeJS.ProcessEnv; exists: boolean }
const calls: Call[] = []

const connection = JSON.stringify([
  { id: 'demo', connections: [{ type: 'credential', id: 'sample' }] },
])

// Capture the exact launch on every platform. The files are deliberately inert.
mock.module('node:child_process', {
  namedExports: {
    ...childProcess,
    execFile: (
      file: string,
      args: string[],
      { env }: { env: NodeJS.ProcessEnv },
      callback: (error: null, stdout: string, stderr: string) => void,
    ) => {
      calls.push({ file, args, env: { ...env }, exists: existsSync(env.HOME ?? '') })
      const connected = args[1] === 'list' && !calls.some((call) => call.args[1] === 'logout')
      const list = connected ? connection : '[]'

      callback(null, args[0] === '--version' ? '1.9.0' : list, '')
    },
  },
})

const { probeAgentCli } = await import('../../local-runtime/agent-cli.ts')
const { deleteAgentCredentials, logoutOpenCode } =
  await import('../../local-runtime/agent-credentials.ts')
const { agentCliEnv, agentEnv, agentLoginEnv } = await import('../../local-runtime/config.ts')
const { engineVersion } = await import('../../../mexerica/engine-update-run.ts')

function assertProfile(env: NodeJS.ProcessEnv, home: string) {
  assert.equal(env.HOME, home)
  assert.equal(env.USERPROFILE, home)
  assert.equal(env.APPDATA, path.join(home, 'AppData', 'Roaming'))
  assert.equal(env.LOCALAPPDATA, path.join(home, 'AppData', 'Local'))
}

for (const provider of ['pi', 'opencode'] as const) {
  test(`${provider} uses one managed profile for authentication and execution, and a fresh one for each version check`, async (t) => {
    const root = mkdtempSync(path.join(tmpdir(), 'probe-'))
    const personal = path.join(root, 'personal')
    const managed = path.join(root, 'managed')
    const file = path.join(root, provider + (process.platform === 'win32' ? '.exe' : ''))
    const env = {
      PATH: root,
      HOME: personal,
      USERPROFILE: personal,
      APPDATA: path.join(personal, 'AppData', 'Roaming'),
      LOCALAPPDATA: path.join(personal, 'AppData', 'Local'),
      SystemRoot: path.join(root, 'system'),
    }

    t.after(() => rmSync(root, { force: true, recursive: true }))
    calls.length = 0
    mkdirSync(managed)
    mkdirSync(personal)
    writeFileSync(file, 'fixture', { mode: 0o700 })
    const authFile = (home: string) => path.join(home, '.pi', 'agent', 'auth.json')

    if (provider === 'pi') {
      for (const home of [managed, personal]) {
        mkdirSync(path.dirname(authFile(home)), { recursive: true })
        writeFileSync(authFile(home), '{"demo":true}')
      }
    }
    const outside = await probeAgentCli(provider, env, managed)
    const withoutHome = await probeAgentCli(provider, env, undefined)

    assert.ok(outside.installed && withoutHome.installed)
    assert.equal(outside.version, '1.9.0')
    assert.equal(withoutHome.loggedIn, null)
    assert.equal(withoutHome.version, '1.9.0')
    assert.equal(await engineVersion(provider, env), '1.9.0')

    assert.equal(outside.loggedIn, true)
    if (provider === 'pi') {
      deleteAgentCredentials(provider, managed)
      assert.ok(!existsSync(authFile(managed)) && existsSync(authFile(personal)))
    } else assert.equal(await logoutOpenCode(env, managed), false)

    const versions = new Set<string>()
    const auth = []

    for (const call of calls) {
      const home = call.env.HOME

      assert.equal(call.file, file)
      assert.ok(call.exists && home)
      assert.equal(call.env.SystemRoot, env.SystemRoot)
      assert.equal(call.env.PATH, root)
      assertProfile(call.env, home)
      if (call.args[0] === '--version') {
        assert.notEqual(home, personal)
        assert.notEqual(home, managed)
        assert.equal(existsSync(home), false)
        versions.add(home)
      } else {
        assert.equal(home, managed)
        auth.push(call.args.join(' '))
      }
    }
    assert.equal(versions.size, 3)
    const list = 'auth list --standalone --format json'

    assert.deepEqual(
      auth,
      provider === 'pi' ? [] : [list, list, 'auth logout demo sample --standalone', list],
    )

    writeFileSync(path.join(root, `${provider}-login.mjs`), '')
    const launch = {
      provider,
      env,
      cliPath: file,
      agentHome: managed,
      bundle: { root, openab: path.join(root, 'openab'), adapters: {} },
      adapter: { entry: 'agent', bridge: 'bridge', version: '1' },
      nodeExecPath: process.execPath,
      workspace: root,
      openabHome: path.join(root, 'openab-home'),
      port: 0,
      authKey: '',
    }

    assertProfile(agentEnv(launch), managed)
    assertProfile(agentLoginEnv(launch), managed)
    assertProfile(env, personal)
  })

  test(`${provider} does not add Windows paths when none are inherited`, () => {
    const env = agentCliEnv({ provider, env: {}, cliPath: provider, agentHome: 'managed' })

    assert.equal(env.HOME, 'managed')
    for (const key of ['USERPROFILE', 'APPDATA', 'LOCALAPPDATA']) assert.ok(!(key in env))
  })
}
