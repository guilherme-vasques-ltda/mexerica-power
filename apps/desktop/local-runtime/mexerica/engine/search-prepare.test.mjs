import assert from 'node:assert/strict'
import { constants } from 'node:fs'
import {
  access,
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  open,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import {
  searchAssets,
  searchTarget,
  verifySearchBinaries,
} from '../../../electron/main/mexerica/engine/search-binaries.ts'

import { pcre2License, prepareSearch } from './search-prepare.mjs'

const targets = [
  'darwin-arm64',
  'darwin-x64',
  'linux-arm64',
  'linux-x64',
  'win32-arm64',
  'win32-x64',
]

async function workspace(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'search-test-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  return directory
}

test('pins both distinct official artifacts and binaries for each desktop target', () => {
  assert.deepEqual(Object.keys(searchAssets).sort(), targets)
  const digests = new Set()
  for (const target of targets) {
    const [platform, arch] = target.split('-')
    const assets = searchTarget(platform, arch)
    assert.equal(assets.length, 2)
    for (const asset of assets) {
      assert.match(
        asset.url,
        /^https:\/\/github\.com\/(BurntSushi\/ripgrep|sharkdp\/fd)\/releases\/download\//u,
      )
      assert.equal(asset.file, asset.tool + (platform === 'win32' ? '.exe' : ''))
      for (const digest of [asset.sha256, asset.archiveSha256]) {
        assert.match(digest, /^[a-f0-9]{64}$/u)
        assert.ok(!digests.has(digest))
        digests.add(digest)
      }
    }
  }
})

test('rejects an unsupported target before touching the filesystem', async () => {
  await assert.rejects(
    prepareSearch('/not-required', 'linux', 'riscv64'),
    /Unsupported search target/u,
  )
  await assert.rejects(
    verifySearchBinaries('/not-required', 'win32', '../x64'),
    /Unsupported search target/u,
  )
})

test('rejects absent or modified offline input without publishing partial output', async (t) => {
  const directory = await workspace(t)
  const sources = path.join(directory, 'search-inputs')
  await mkdir(sources)
  await assert.rejects(prepareSearch(directory, 'linux', 'x64'), { code: 'ENOENT' })
  for (const { archive } of searchTarget('linux', 'x64'))
    await writeFile(path.join(sources, archive), 'not the upstream archive')
  await assert.rejects(prepareSearch(directory, 'linux', 'x64'), /Invalid search archive/u)
  await assert.rejects(access(path.join(directory, 'search-binaries')), { code: 'ENOENT' })
})

test('requires both packaged binaries at fixed paths and rejects same-size replacements', async (t) => {
  const directory = await workspace(t)
  const output = path.join(directory, 'search-binaries', 'linux-x64')
  await mkdir(output, { recursive: true })
  await assert.rejects(verifySearchBinaries(directory, 'linux', 'x64'), { code: 'ENOENT' })
  const [rg, fd] = searchTarget('linux', 'x64')
  await writeFile(path.join(output, rg.file), Buffer.alloc(rg.size), { mode: 0o755 })
  await writeFile(path.join(output, fd.file), Buffer.alloc(fd.size), { mode: 0o755 })
  await assert.rejects(
    verifySearchBinaries(directory, 'linux', 'x64'),
    /Invalid search binary digest/u,
  )
})

test(
  'rejects symbolic links to an executable or the target directory',
  { skip: process.platform === 'win32' },
  async (t) => {
    const directory = await workspace(t)
    const output = path.join(directory, 'search-binaries', 'linux-x64')
    await mkdir(path.dirname(output))
    const outside = path.join(directory, 'outside')
    await mkdir(outside)
    await symlink(outside, output)
    await assert.rejects(
      verifySearchBinaries(directory, 'linux', 'x64'),
      /Invalid search directory/u,
    )
    await rm(output)
    await mkdir(output)
    await symlink(path.join(outside, 'rg'), path.join(output, 'rg'))
    await assert.rejects(verifySearchBinaries(directory, 'linux', 'x64'), /Invalid search binary/u)
  },
)

const upstreamArchives = process.env.MEXERICA_SEARCH_TEST_ARCHIVES

test(
  'prepares and verifies all six official targets from preloaded local archives',
  { skip: !upstreamArchives },
  async (t) => {
    const directory = await workspace(t)
    const inputs = path.join(directory, 'search-inputs')
    await mkdir(inputs)
    for (const { archive } of searchTarget('linux', 'x64'))
      await copyFile(path.join(upstreamArchives, archive), path.join(inputs, archive))
    const license = path.join(inputs, pcre2License.file)
    await writeFile(license, 'not the upstream license')
    await assert.rejects(prepareSearch(directory, 'linux', 'x64'), /Invalid PCRE2 license digest/u)
    await assert.rejects(access(path.join(directory, 'search-binaries')), { code: 'ENOENT' })
    await copyFile(path.join(upstreamArchives, pcre2License.file), license)
    for (const target of targets) {
      const [platform, arch] = target.split('-')
      for (const { archive } of searchTarget(platform, arch))
        await copyFile(path.join(upstreamArchives, archive), path.join(inputs, archive))
      const output = await prepareSearch(directory, platform, arch)
      const paths = await verifySearchBinaries(directory, platform, arch)
      assert.equal(paths.rg, path.join(output, platform === 'win32' ? 'rg.exe' : 'rg'))
      assert.equal(paths.fd, path.join(output, platform === 'win32' ? 'fd.exe' : 'fd'))
      const notices = await readFile(path.join(output, 'THIRD-PARTY-NOTICES.txt'), 'utf8')
      for (const heading of ['PCRE2 10.46', 'rg 16.0.0', 'fd 10.5.2'])
        assert.ok(notices.includes(heading))
      if (process.platform !== 'win32') {
        assert.equal((await stat(output)).mode & 0o777, 0o755)
        await access(paths.rg, constants.X_OK)
      }
      await chmod(paths.fd, 0o755)
      const fd = await open(paths.fd, 'r+')
      try {
        await fd.write(Buffer.from([0]), 0, 1, 0)
      } finally {
        await fd.close()
      }
      await assert.rejects(
        verifySearchBinaries(directory, platform, arch),
        /Invalid search binary digest/u,
      )
      await rm(paths.fd)
      await assert.rejects(verifySearchBinaries(directory, platform, arch), { code: 'ENOENT' })
    }
  },
)
