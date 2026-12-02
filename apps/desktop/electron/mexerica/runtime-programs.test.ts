import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

test(
  'the Desktop offers only permitted auxiliaries from a custom runtime bundle',
  {
    skip: process.platform === 'win32',
  },
  () => {
    const home = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'runtime-programs-')))

    try {
      const root = path.join(home, 'bundle')
      const official = path.join(home, '.nuphos')
      const sentinel = path.join(official, 'sentinel')
      const earlier = new Date('2000-01-01T00:00:00Z')

      fs.mkdirSync(root)
      fs.mkdirSync(official)
      fs.writeFileSync(sentinel, '// Inert fixture\n')
      fs.utimesSync(sentinel, earlier, earlier)

      const result = spawnSync(
        process.execPath,
        [
          '--experimental-strip-types',
          '--input-type=module',
          '-e',
          `
      import assert from 'node:assert/strict'
      import fs from 'node:fs'
      import path from 'node:path'
      import { agentLoginEnv, agentEnv, openabEnv } from ${JSON.stringify(new URL('../main/local-runtime/config.ts', import.meta.url).href)}
      import { localFileConnectors } from ${JSON.stringify(new URL('../main/local-runtime/attachment-stream.ts', import.meta.url).href)}
      import { loginWrapper } from ${JSON.stringify(new URL('../main/local-runtime/login-target.ts', import.meta.url).href)}
      import { cuaDriverConfig } from ${JSON.stringify(new URL('../main/local-runtime/cua-stream.ts', import.meta.url).href)}
      import { shellGuardEnv } from ${JSON.stringify(new URL('../main/local-runtime/shell-guard.ts', import.meta.url).href)}
      import { screenHost } from ${JSON.stringify(new URL('../main/local-runtime/mac-screen.ts', import.meta.url).href)}
      const root = process.env.NUPHOS_LOCAL_RUNTIME_DIR
      const home = process.env.HOME
      const target = { cliPath: '/example/codex', agentHome: home, env: { HOME: home } }
      const launch = {
        ...target, provider: 'codex', bundle: { root }, adapter: { bridge: '' },
        nodeExecPath: process.execPath, authKey: 'synthetic', workspace: home, openabHome: home,
        ownsMachine: true,
      }
      const stream = localFileConnectors(() => ({ workspace: home }), root, () => null)
      const files = ['codex-login.mjs', 'attachment-job.mjs', 'session-home-reclaim-job.mjs', 'panel-job.mjs',
        'cua-driver', 'cua-permission', 'runtime-guard.sh', 'mac-screen-host']

      for (const name of files)
        fs.symlinkSync(path.join(home, '.nuphos', 'sentinel'), path.join(root, name))
      assert.deepEqual(agentLoginEnv(launch), {})
      assert.equal(openabEnv(launch).OPENAB_RUNTIME_JOBS, undefined)
      assert.equal(stream.connectAttachments(), null)
      assert.throws(() => loginWrapper('codex', root, target))
      assert.equal(cuaDriverConfig(root, false, 'darwin'), null)
      assert.throws(() => agentEnv(launch), /Nuphos installation/)
      assert.throws(() => shellGuardEnv(launch), /Nuphos installation/)
      assert.throws(() => screenHost(root, 'darwin'), /Nuphos installation/)

      for (const name of files) {
        fs.unlinkSync(path.join(root, name))
        fs.writeFileSync(path.join(root, name), '')
      }
      const vars = openabEnv(launch)
      assert.ok(JSON.parse(vars.OPENAB_RUNTIME_LOGIN_COMMAND).includes(path.join(root, files[0])))
      const jobs = JSON.parse(vars.OPENAB_RUNTIME_JOBS)
      for (const [name, file] of Object.entries({
        attachments: files[1], 'session-homes': files[2], 'session-homes-v2': files[2], panel: files[3],
      }))
        assert.equal(jobs[name].at(-1), path.join(root, file))
      const connection = stream.connectAttachments()
      assert.ok(connection)
      connection.close()
      assert.equal(loginWrapper('codex', root, target).args[0], path.join(root, files[0]))
      assert.equal(cuaDriverConfig(root, false, 'darwin').command, path.join(root, files[4]))
      assert.equal(agentEnv(launch).NUPHOS_CUA_PERMISSION_CLIENT, path.join(root, files[5]))
      assert.equal(shellGuardEnv(launch).BASH_ENV, path.join(root, files[6]))
      assert.equal(screenHost(root, 'darwin'), path.join(root, files[7]))
    `,
        ],
        { env: { HOME: home, NUPHOS_LOCAL_RUNTIME_DIR: root }, encoding: 'utf8' },
      )

      assert.equal(result.status, 0, result.stderr)
      assert.equal(fs.statSync(sentinel).atimeMs, earlier.getTime())
      assert.equal(fs.readFileSync(sentinel, 'utf8'), '// Inert fixture\n')
    } finally {
      fs.rmSync(home, { recursive: true, force: true })
    }
  },
)
