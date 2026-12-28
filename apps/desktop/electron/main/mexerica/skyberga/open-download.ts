// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Opens a file the person's Chrome just downloaded, in the app this computer uses for it. Only
// documents, pictures, sound and video: a program or a script is for the person to open.
import { lstat, readdir } from 'node:fs/promises'
import { basename, extname, isAbsolute, join } from 'node:path'

import { fields } from './settings-wire.ts'

/** `path` is known only when the person let Chrome tell where it saves. */
export type Download = { name: string; bytes: number; path: string | null }
export type Opened = 'opened' | 'not_found' | 'not_allowed' | 'failed'
export type OpenDownload = (file: Download, signal: AbortSignal) => Promise<Opened | null>

const RECENT_MS = 24 * 60 * 60_000
const OPENS = new Set(
  (
    'pdf txt csv tsv rtf md json doc docx xls xlsx ppt pptx odt ods odp pages numbers key epub ' +
    'png jpg jpeg gif webp heic bmp tif tiff mp3 m4a wav ogg mp4 mov webm'
  ).split(' '),
)

export function readDownload(value: unknown): Download | null {
  if (!fields(value, ['name', 'bytes', 'path'])) return null
  const { name, bytes, path } = value

  if (
    typeof name !== 'string' ||
    !name ||
    name.length > 255 ||
    /[/\\\0]/.test(name) ||
    typeof bytes !== 'number' ||
    !Number.isSafeInteger(bytes) ||
    bytes < 0 ||
    !(path === null || (typeof path === 'string' && isAbsolute(path) && !path.includes('\0')))
  )
    return null

  return { name, bytes, path }
}

/** Chrome saves a repeated name as `name (1).ext`. */
function sameName(saved: string, name: string) {
  const ext = extname(name)
  const stem = basename(name, ext)

  return (
    saved === name ||
    (saved.startsWith(`${stem} (`) &&
      saved.endsWith(`)${ext}`) &&
      /^\d+$/.test(saved.slice(stem.length + 2, saved.length - ext.length - 1)))
  )
}

type Electron = {
  app: { getPath: (name: 'downloads') => string }
  shell: { openPath: (path: string) => Promise<string> }
}

export function downloadOpener({ app, shell }: Electron): OpenDownload {
  /** The newest file that is this download: same size, saved a short time ago, never a link. */
  async function find({ name, bytes, path }: Download) {
    const folder = app.getPath('downloads')
    const paths = path
      ? [path]
      : (await readdir(folder).catch(() => []))
          .filter((saved) => sameName(saved, name))
          .map((saved) => join(folder, saved))
    const found = await Promise.all(
      paths.map(async (at) => ({ at, file: await lstat(at).catch(() => null) })),
    )

    return found
      .flatMap(({ at, file }) =>
        file?.isFile() && file.size === bytes ? [{ at, saved: file.mtimeMs }] : [],
      )
      .filter(({ saved }) => Date.now() - saved < RECENT_MS)
      .sort((a, b) => b.saved - a.saved)[0]?.at
  }

  return async (download, signal) => {
    const path = await find(download)

    if (!path) return 'not_found'
    if (!OPENS.has(extname(path).slice(1).toLowerCase())) return 'not_allowed'
    if (signal.aborted) return null

    return (await shell.openPath(path).catch(() => 'failed')) ? 'failed' : 'opened'
  }
}
