// Mexerica: FFmpeg for a computer that has none. Its project publishes only the source, so this takes the
// builds it points people to (gyan.dev for Windows) or, for the Mac and Linux, Martin Riedl's. They are
// GPL programs of their own, downloaded to the person's folder and never shipped with Mexerica (NOTICE).
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'

import { fetchProgram, programsFolder } from './fetched-program.mjs'

const VERSION = '9.1'
const GYAN = 'https://github.com/GyanD/codexffmpeg/releases/download/9.1/'
const RIEDL = 'https://ffmpeg.martin-riedl.de/download/'
const pair = (build, ffmpeg, ffprobe) => [
  { url: `${RIEDL}${build}/ffmpeg.zip`, sha256: ffmpeg },
  { url: `${RIEDL}${build}/ffprobe.zip`, sha256: ffprobe },
]
const WINDOWS = [
  {
    url: `${GYAN}ffmpeg-9.1-essentials_build.zip`,
    sha256: 'b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd',
  },
]
const BUILDS = {
  'win32-x64': WINDOWS,
  // Windows on ARM runs programs made for x64.
  'win32-arm64': WINDOWS,
  'darwin-arm64': pair(
    'macos/arm64/1795207104_9.1',
    '1f66e9a690a7f1c9e60b012379f8869c11818d1797f45b21dbb2f2564ba61ae1',
    '6ef2df5f575042923a28537ab37adf936f28bf3e7b85de23a1447ed447ec1dbd',
  ),
  'darwin-x64': pair(
    'macos/amd64/1795212433_9.1',
    '35b3d82cccc2c1d644d49d15f5e57eb913a08ef68f798042c90eecec62c51f1e',
    '41ca7b7cba7992e33f1da3f1bf54db8ec103a4d387b1bfac3162062e8b1074ad',
  ),
  'linux-x64': pair(
    'linux/amd64/1795205506_9.1',
    '707d4fa675932cc310e39e1506ac9224049786119689e345fed1c453a8a0896e',
    '5e4c53c9c86d6371027efa83d62c2cea00e02ded0234d8cc952d06c9259e4b33',
  ),
  'linux-arm64': pair(
    'linux/arm64/1795204341_9.1',
    'e42242dd20b01cf9fe6cff1902b6e5e72be07c2b551d95abc8f332cdb0ff7d86',
    'a1561aa2136bce9f51dac9b13be4480466a3031f82907d551619dcdc3b867ccc',
  ),
}
const suffix = process.platform === 'win32' ? '.exe' : ''

/** Takes the two programs out of a zip, by its list of files at the end. */
async function unzip(archive, folder) {
  const zip = await readFile(archive)
  const end = zip.lastIndexOf(Buffer.from('PK\x05\x06'))
  let at = zip.readUInt32LE(end + 16)

  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    const nameLength = zip.readUInt16LE(at + 28)
    const name = zip
      .toString('utf8', at + 46, at + 46 + nameLength)
      .split('/')
      .at(-1)

    if (name === `ffmpeg${suffix}` || name === `ffprobe${suffix}`) {
      const local = zip.readUInt32LE(at + 42)
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
      const packed = zip.subarray(start, start + zip.readUInt32LE(at + 20))

      await writeFile(
        join(folder, name),
        zip.readUInt16LE(at + 10) === 0 ? packed : inflateRawSync(packed),
        { mode: 0o755 },
      )
    }
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32)
  }
}

export const ffmpegFolder = (base = programsFolder()) => join(base, 'ffmpeg', VERSION)

/** Where that download keeps `ffmpeg` or `ffprobe`. */
export const fetchedFfmpeg = (name, base) => join(ffmpegFolder(base), `${name}${suffix}`)

export const hasFetchedFfmpeg = (base) => existsSync(join(ffmpegFolder(base), `ffprobe${suffix}`))

export async function fetchFfmpeg({ signal, base } = {}) {
  const files = BUILDS[`${process.platform}-${process.arch}`]

  if (!files) throw new Error(`there is no FFmpeg for ${process.platform}-${process.arch}`)
  await fetchProgram({
    folder: ffmpegFolder(base),
    ready: `ffprobe${suffix}`,
    files: files.map((file) => ({ ...file, unpack: unzip })),
    signal,
  })
}

/** Run by itself, as an agent does once the person agreed, it downloads and says so. */
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await fetchFfmpeg()
  console.log('FFmpeg is ready.')
}
