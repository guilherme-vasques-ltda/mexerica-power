import assert from 'node:assert/strict'
import * as childProcess from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { mock, test } from 'node:test'

type Call = { file: string; args: string[]; env: NodeJS.ProcessEnv; exists: boolean }
const calls: Call[] = []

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
      callback(null, args[0] === '--version' ? '1.9.0' : '[]', '')
    },
  },
})

const { probeAgentCli } = await import('../../local-runtime/agent-cli.ts')
const { engineVersion } = await import('../../../mexerica/engine-update-run.ts')

for (const provider of ['pi', 'opencode'] as const) {
  test(`${provider} version checks never borrow the login or personal home`, async (t) => {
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
    const outside = await probeAgentCli(provider, env, managed)
    const withoutHome = await probeAgentCli(provider, env, undefined)

    assert.ok(outside.installed && withoutHome.installed)
    assert.equal(outside.version, '1.9.0')
    assert.equal(withoutHome.loggedIn, null)
    assert.equal(withoutHome.version, '1.9.0')
    assert.equal(await engineVersion(provider, env), '1.9.0')

    const versions = new Set<string>()
    const auth = []

    for (const call of calls) {
      const home = call.env.HOME

      assert.equal(call.file, file)
      assert.ok(call.exists && home)
      assert.equal(call.env.SystemRoot, env.SystemRoot)
      assert.equal(call.env.PATH, root)
      assert.equal(call.env.USERPROFILE, home)
      assert.equal(call.env.APPDATA, path.join(home, 'AppData', 'Roaming'))
      assert.equal(call.env.LOCALAPPDATA, path.join(home, 'AppData', 'Local'))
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
    assert.deepEqual(auth, provider === 'pi' ? [] : ['auth list --standalone --format json'])
    assert.equal(env.USERPROFILE, personal)
  })
}
