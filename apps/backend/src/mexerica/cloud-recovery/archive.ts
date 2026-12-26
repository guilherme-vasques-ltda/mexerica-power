// The copy's content: a gzipped tar of the team's files with a manifest of their checksums at
// the end, so any standard tool opens an export.
import { createHash } from 'node:crypto'
import { constants, createWriteStream } from 'node:fs'
import { mkdir, open } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGunzip, createGzip } from 'node:zlib'

import { extract, pack } from 'tar-stream'

import { RecoveryError } from './ports'
import { teamFiles } from './scope'

import type { Readable } from 'node:stream'

const MANIFEST = 'manifest.json'
const PREFIX = 'files/'

export type Manifest = {
  version: 1
  teamId: string
  artifactId: string
  imageVersion: string
  files: { path: string; size: number; sha256: string }[]
  excluded: string[]
}

export function meter() {
  const hash = createHash('sha256')
  let size = 0
  const through = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      hash.update(chunk)
      size += chunk.length
      done(null, chunk)
    },
  })

  return { through, result: () => ({ size, sha256: hash.digest('hex') }) }
}

/** A file that changes size while it is read fails the whole archive. */
export function packTeam(
  root: string,
  about: Pick<Manifest, 'teamId' | 'artifactId' | 'imageVersion'>,
): Readable {
  const tar = pack()
  const gzip = createGzip()
  const write = async () => {
    const { files, folders, excluded } = await teamFiles(root)
    const manifest: Manifest = { version: 1, ...about, files: [], excluded }

    // Empty folders count: a git repository does not open without some of its own.
    for (const path of folders) tar.entry({ name: `${PREFIX}${path}/`, type: 'directory' })
    for (const path of files) {
      const handle = await open(join(root, path), constants.O_RDONLY | constants.O_NOFOLLOW)

      try {
        const { size, mode } = await handle.stat()
        const measured = meter()
        const entry = tar.entry({ name: PREFIX + path, size, mode: mode & 0o777 })

        await pipeline(handle.createReadStream(), measured.through, entry)
        manifest.files.push({ path, ...measured.result() })
      } finally {
        await handle.close()
      }
    }
    tar.entry({ name: MANIFEST }, JSON.stringify(manifest))
    tar.finalize()
  }

  tar.on('error', (error) => gzip.destroy(error))
  tar.pipe(gzip)
  write().catch((error: unknown) => gzip.destroy(error as Error))

  return gzip
}

const damaged = () => new RecoveryError('artifact_damaged')

function safePath(name: string): string {
  const path = name.slice(PREFIX.length)
  const unsafe = path.split('/').some((part) => part === '' || part === '.' || part === '..')

  if (!name.startsWith(PREFIX) || unsafe || path.includes('\0')) throw damaged()

  return path
}

/** Writes into an empty folder and accepts it only if it is exactly what the manifest lists. */
export async function unpackTeam(source: Readable, into: string): Promise<Manifest> {
  const tar = extract()
  const seen = new Map<string, string>()
  let manifest: Manifest | undefined
  const read = async () => {
    for await (const entry of tar) {
      const { name, type, mode } = entry.header

      if ((type !== 'file' && type !== 'directory') || manifest) throw damaged()
      if (type === 'directory') {
        await mkdir(join(into, safePath(name.replace(/\/$/, ''))), { recursive: true })
        entry.resume()
        continue
      }
      if (name === MANIFEST) {
        manifest = JSON.parse(
          Buffer.concat((await Array.fromAsync(entry)) as Buffer[]).toString(),
        ) as Manifest
        continue
      }
      const path = safePath(name)
      const target = join(into, path)
      const measured = meter()

      await mkdir(dirname(target), { recursive: true })
      await pipeline(entry, measured.through, createWriteStream(target, { flags: 'wx', mode }))
      seen.set(path, measured.result().sha256)
    }
  }

  await Promise.all([pipeline(source, createGunzip(), tar), read()])
  const listed = manifest?.files ?? []

  if (
    manifest?.version !== 1 ||
    listed.length !== seen.size ||
    listed.some((file) => seen.get(file.path) !== file.sha256)
  )
    throw damaged()

  return manifest
}
