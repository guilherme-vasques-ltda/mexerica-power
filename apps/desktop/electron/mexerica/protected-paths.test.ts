import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { withinProtectedPath } from '../../../../brand/protected-paths.ts'

const endpoint = new URL('../api-endpoint.ts', import.meta.url).href
const signIn = new URL('../auth/yaml-file.ts', import.meta.url).href
const hostPaths = new URL('./cli-host-paths.ts', import.meta.url).href

function launch(home: string, overrides: Record<string, string>, code: string) {
  return spawnSync(
    process.execPath,
    ['--experimental-strip-types', '--input-type=module', '-e', code],
    { encoding: 'utf8', env: { HOME: home, ...overrides } },
  )
}

test('Windows reserves whole path components, including extended and case-varied paths', () => {
  const root = 'C:\\Users\\Example\\AppData\\Roaming\\Nuphos'

  assert.equal(withinProtectedPath('win32', 'c:/users/EXAMPLE/AppData/Roaming/NUPHOS', root), true)
  assert.equal(
    withinProtectedPath(
      'win32',
      '\\\\?\\C:\\Users\\Example\\AppData\\Roaming\\Nuphos. \\config',
      root,
    ),
    true,
  )
  assert.equal(withinProtectedPath('win32', `${root}-other\\cli.yaml`, root), false)
  assert.equal(
    withinProtectedPath(
      'win32',
      '\\\\?\\UNC\\Server\\Share\\NUPHOS\\agent',
      '\\\\server\\share\\nuphos',
    ),
    true,
  )
})

test(
  'launch and backend changes refuse official paths without reading or changing sentinels',
  {
    skip: process.platform === 'win32',
  },
  () => {
    const home = fs.mkdtempSync(path.join(tmpdir(), 'protected-config-'))

    try {
      const official = path.join(home, '.config', 'nuphos')
      const custom = path.join(home, 'custom')
      const alias = path.join(home, 'alias')
      const missingAlias = path.join(home, 'dangling')
      const parentAlias = path.join(home, 'parent-alias')
      const files = {
        'cli.yaml': 'original cli',
        'desktop.yaml': 'original desktop',
        'cli.api-url': 'https://official.example.test',
      }
      const earlier = new Date(2000, 0, 1)

      fs.mkdirSync(official, { recursive: true })
      fs.mkdirSync(custom)
      for (const [name, contents] of Object.entries(files)) {
        const file = path.join(official, name)

        fs.writeFileSync(file, contents, { mode: 0o600 })
        fs.utimesSync(file, earlier, earlier)
      }
      fs.symlinkSync(official, alias)
      fs.symlinkSync(path.join(official, 'does-not-exist'), missingAlias)
      fs.mkdirSync(path.join(official, 'nested'))
      fs.symlinkSync(path.join(official, 'nested'), path.join(home, 'pivot'))
      fs.symlinkSync('pivot/..', parentAlias)
      for (const dir of [official, alias, missingAlias, parentAlias]) {
        const result = launch(
          home,
          { NUPHOS_CLI_CONFIG: path.join(dir, 'cli.yaml') },
          `await import(${JSON.stringify(endpoint)})`,
        )

        assert.equal(result.status, 1)
        assert.match(result.stderr, /NUPHOS_CLI_CONFIG must not point into a Nuphos installation/u)
      }
      fs.unlinkSync(alias)
      fs.symlinkSync(path.join(official, 'cli.api-url'), path.join(custom, 'cli.api-url'))
      const sidecar = launch(
        home,
        { NUPHOS_CLI_CONFIG: path.join(custom, 'cli.yaml') },
        `await import(${JSON.stringify(endpoint)})`,
      )

      assert.equal(sidecar.status, 1)
      assert.match(sidecar.stderr, /NUPHOS_CLI_CONFIG must not point into a Nuphos installation/u)
      fs.unlinkSync(path.join(custom, 'cli.api-url'))
      fs.symlinkSync(custom, alias)
      const run = launch(
        home,
        { NUPHOS_CLI_CONFIG: path.join(alias, 'cli.yaml'), ALIAS: alias, OFFICIAL: official },
        `
      import assert from 'node:assert/strict'
      import fs from 'node:fs'
      const endpoint = await import(${JSON.stringify(endpoint)})
      const { readYaml, writeYaml } = await import(${JSON.stringify(signIn)})
      const { DESKTOP_CONFIG_PATH } = await import(new URL('cli-config-path.ts', ${JSON.stringify(endpoint)}))
      assert.equal(endpoint.setApiUrl('https://custom.example.test'), 'https://custom.example.test')
      await writeYaml(DESKTOP_CONFIG_PATH, { fixture: true })
      assert.deepEqual(await readYaml(DESKTOP_CONFIG_PATH), { fixture: true })
      fs.unlinkSync(process.env.ALIAS)
      fs.symlinkSync(process.env.OFFICIAL, process.env.ALIAS)
      for (const next of ['https://another.example.test', null]) {
        assert.throws(() => endpoint.setApiUrl(next), /Nuphos installation/)
        assert.equal(endpoint.apiUrl(), 'https://custom.example.test')
      }
      await assert.rejects(readYaml(DESKTOP_CONFIG_PATH), /Nuphos installation/)
      await assert.rejects(writeYaml(DESKTOP_CONFIG_PATH, { replace: true }), /Nuphos installation/)
    `,
      )

      assert.equal(run.status, 0, run.stderr)
      assert.equal(
        fs.readFileSync(path.join(custom, 'cli.api-url'), 'utf8'),
        'https://custom.example.test\n',
      )
      for (const [name, contents] of Object.entries(files)) {
        const file = path.join(official, name)

        assert.equal(fs.statSync(file).atimeMs, earlier.getTime())
        assert.equal(fs.readFileSync(file, 'utf8'), contents)
      }
      assert.equal(fs.existsSync(path.join(official, 'does-not-exist')), false)
    } finally {
      fs.rmSync(home, { recursive: true, force: true })
    }
  },
)

test(
  'Linux refuses the packaged Nuphos profile under default and XDG config without content access',
  { skip: process.platform !== 'linux' },
  () => {
    const home = fs.mkdtempSync(path.join(tmpdir(), 'protected-profile-'))
    const code = `await import(${JSON.stringify(endpoint)})`
    const earlier = new Date('2000-01-01T00:00:00Z')

    try {
      for (const base of [path.join(home, '.config'), path.join(home, 'xdg')]) {
        const root = path.join(base, 'Nuphos')
        const settings: Record<string, string> =
          path.basename(base) === 'xdg' ? { XDG_CONFIG_HOME: base } : {}
        const alias = path.join(base, 'alias')
        const file = path.join(root, 'cli.api-url')
        const missing = path.join(root, 'not-installed')

        fs.mkdirSync(root, { recursive: true })
        fs.writeFileSync(file, 'https://sentinel.example.test\n')
        fs.utimesSync(file, earlier, earlier)
        fs.symlinkSync(root, alias)
        for (const dir of [root, alias, missing, path.join(alias, 'not-installed')]) {
          const result = launch(
            home,
            { ...settings, NUPHOS_CLI_CONFIG: path.join(dir, 'cli.yaml') },
            code,
          )

          assert.equal(result.status, 1)
          assert.match(result.stderr, /must not point into a Nuphos installation/u)
        }
        assert.equal(fs.statSync(file).atimeMs, earlier.getTime())
        assert.equal(fs.readFileSync(file, 'utf8'), 'https://sentinel.example.test\n')
        assert.equal(fs.existsSync(missing), false)

        for (const dir of [base, path.join(base, 'Nuphos-neighbor')]) {
          const result = launch(
            home,
            { ...settings, NUPHOS_CLI_CONFIG: path.join(dir, 'cli.yaml') },
            `
            const { setApiUrl } = await import(${JSON.stringify(endpoint)})
            setApiUrl('https://custom.example.test')
          `,
          )

          assert.equal(result.status, 0, result.stderr)
          assert.equal(
            fs.readFileSync(path.join(dir, 'cli.api-url'), 'utf8'),
            'https://custom.example.test\n',
          )
        }
      }
    } finally {
      fs.rmSync(home, { recursive: true, force: true })
    }
  },
)

test(
  'agent homes and runtime bundles refuse direct and aliased official paths',
  {
    skip: process.platform === 'win32',
  },
  () => {
    const home = fs.mkdtempSync(path.join(tmpdir(), 'protected-agent-'))

    try {
      const official = path.join(home, '.local', 'share', 'nuphos')
      const alias = path.join(home, 'alias')
      const legitimate = path.join(home, 'custom-bundle')
      const safeHome = path.join(home, 'custom-agent')
      const code = `const { cliHostPaths } = await import(${JSON.stringify(hostPaths)}); console.log(JSON.stringify(cliHostPaths(undefined)))`

      fs.mkdirSync(official, { recursive: true })
      fs.symlinkSync(official, alias)
      for (const dir of [official, alias]) {
        for (const setting of ['NUPHOS_AGENT_HOME', 'NUPHOS_LOCAL_RUNTIME_DIR']) {
          const run = launch(
            home,
            {
              NUPHOS_LOCAL_RUNTIME_DIR: legitimate,
              NUPHOS_AGENT_HOME: safeHome,
              [setting]: path.join(dir, 'not-installed'),
            },
            code,
          )

          assert.equal(run.status, 1)
          assert.ok(run.stderr.includes(`${setting} must not point into a Nuphos installation`))
        }
      }
      const run = launch(
        home,
        { NUPHOS_LOCAL_RUNTIME_DIR: legitimate, NUPHOS_AGENT_HOME: safeHome },
        code,
      )

      assert.equal(run.status, 0, run.stderr)
      const physicalHome = fs.realpathSync(home)

      assert.deepEqual(JSON.parse(run.stdout), {
        bundleRoot: path.join(physicalHome, path.basename(legitimate)),
        dataDir: path.join(physicalHome, path.basename(safeHome)),
      })
      assert.deepEqual(fs.readdirSync(official), [])
    } finally {
      fs.rmSync(home, { recursive: true, force: true })
    }
  },
)
