import { describe, expect, test } from 'bun:test'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const sdk = resolve(import.meta.dir, '..')
const run = (cwd: string, ...cmd: string[]) =>
  Bun.spawnSync({ cmd, cwd, stdout: 'pipe', stderr: 'pipe', env: { ...process.env, CI: '1' } })

describe('the guide, followed from the template', () => {
  test('names the commands this test runs', async () => {
    const guide = await readFile(join(sdk, 'README.md'), 'utf8')

    for (const step of ['bun install', 'bun run typecheck', 'bun test', 'file:'])
      expect(guide).toContain(step)
  })

  test('a copy of the template installs, compiles and passes the kit tests', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'plugin-guide-'))

    try {
      const copy = join(dir, 'my-plugin')

      await cp(join(sdk, 'template'), copy, { recursive: true })
      const file = join(copy, 'package.json')
      const pkg = JSON.parse(await readFile(file, 'utf8'))

      pkg.dependencies['@mexerica/plugin-sdk'] = `file:${sdk}`
      await writeFile(file, JSON.stringify(pkg, null, 2))

      for (const cmd of [
        ['bun', 'install'],
        ['bun', 'run', 'typecheck'],
        ['bun', 'test'],
      ]) {
        const result = run(copy, ...cmd)

        if (result.exitCode !== 0)
          throw new Error(`${cmd.join(' ')}: ${result.stdout}${result.stderr}`)
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }, 120_000)
})
