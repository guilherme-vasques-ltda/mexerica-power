import { createHash } from 'node:crypto'
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'

import { unzipSync } from 'fflate'

import {
  searchBundleFolder,
  searchTarget,
} from '../../../electron/main/mexerica/engine/search-binaries.ts'

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

export const pcre2License = {
  file: 'PCRE2-10.46-LICENCE.md',
  url: 'https://raw.githubusercontent.com/PCRE2Project/pcre2/pcre2-10.46/LICENCE.md',
  sha256: '9cf7ac6976099a1d856826d3ef1b093bd6b84489dc6100628ac79e740cf9885a',
}

function tarEntries(archive, wanted) {
  const tar = gunzipSync(archive, { maxOutputLength: 16 * 1024 * 1024 })
  const entries = new Map()
  const text = (bytes) => bytes.toString('utf8').split('\0', 1)[0]
  for (let start = 0; start + 512 <= tar.length;) {
    const header = tar.subarray(start, start + 512)
    if (header[0] === 0) break
    const sizeField = text(header.subarray(124, 136)).trim()
    if (!/^[0-7]+$/u.test(sizeField)) throw new Error('Invalid search TAR entry size')
    const size = Number.parseInt(sizeField, 8)
    const data = start + 512
    if (data + size > tar.length) throw new Error('Truncated search TAR entry')

    const name = text(header.subarray(0, 100))
    if (wanted.has(name)) {
      if ((header[156] !== 0 && header[156] !== 48) || entries.has(name))
        throw new Error('Invalid search TAR member')
      entries.set(name, tar.subarray(data, data + size))
    }
    start = data + Math.ceil(size / 512) * 512
  }
  return entries
}

async function checkedInput(filename, expected, limit, label) {
  const stat = await lstat(filename)
  if (!stat.isFile() || stat.size > limit) throw new Error(`Invalid ${label} file`)
  const bytes = await readFile(filename)
  if (sha256(bytes) !== expected) throw new Error(`Invalid ${label} digest`)
  return bytes
}

async function load(inputs, spec) {
  const archive = await checkedInput(
    path.join(inputs, spec.archive),
    spec.archiveSha256,
    8 * 1024 * 1024,
    'search archive',
  )
  const members = [spec.file, ...spec.licenses].map((name) => `${spec.folder}/${name}`)
  const wanted = new Set(members)
  const entries = spec.archive.endsWith('.zip')
    ? new Map(Object.entries(unzipSync(archive, { filter: ({ name }) => wanted.has(name) })))
    : tarEntries(archive, wanted)
  const [binary, ...licenses] = members.map((member) => {
    const bytes = entries.get(member)
    if (!bytes?.length) throw new Error(`Missing search archive member: ${member}`)
    return bytes
  })
  if (binary.length !== spec.size || sha256(binary) !== spec.sha256)
    throw new Error(`Invalid search binary digest: ${spec.file}`)

  return { binary, licenses }
}

/**
 * Stage the pinned archives and PCRE2 license in <directory>/search-inputs first.
 * Publish only the returned <directory>/search-binaries/<platform>-<arch> folder.
 */
export async function prepareSearch(directory, platform, arch, source) {
  const specs = searchTarget(platform, arch)
  const root = await realpath(directory)
  const inputs = source ?? path.join(root, 'search-inputs')
  const loaded = await Promise.all(specs.map((spec) => load(inputs, spec)))
  const pcre2 = await checkedInput(
    path.join(inputs, pcre2License.file),
    pcre2License.sha256,
    64 * 1024,
    'PCRE2 license',
  )

  const output = path.join(root, searchBundleFolder)
  await mkdir(output, { recursive: true })
  if (!(await lstat(output)).isDirectory() || (await realpath(output)) !== output)
    throw new Error('Invalid search directory')

  const target = path.join(output, `${platform}-${arch}`)
  const stage = await mkdtemp(path.join(output, '.prepare-'))
  try {
    const notices = [`PCRE2 10.46 — ${pcre2.toString('utf8')}`]
    for (const [index, spec] of specs.entries()) {
      const { binary, licenses } = loaded[index]
      await writeFile(path.join(stage, spec.file), binary, { mode: 0o555, flag: 'wx' })
      for (const [i, name] of spec.licenses.entries())
        notices.push(
          `${spec.tool} ${spec.version} — ${name}\n${Buffer.from(licenses[i]).toString('utf8')}`,
        )
    }
    await writeFile(path.join(stage, 'THIRD-PARTY-NOTICES.txt'), notices.join('\n\n'), {
      mode: 0o444,
      flag: 'wx',
    })
    await chmod(stage, 0o755)
    await rename(stage, target)
    return target
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}
