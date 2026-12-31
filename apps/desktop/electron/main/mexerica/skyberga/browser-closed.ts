// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFile } from 'node:child_process'
import { basename } from 'node:path'

/** The programs running now, by path. It reads no app from disk, which is slow on a Mac just started. */
const programs = () =>
  new Promise<string>((resolve, reject) => {
    execFile(
      '/bin/ps',
      ['-axo', 'comm='],
      { encoding: 'utf8', timeout: 2000, maxBuffer: 1024 * 1024 },
      (error, out) =>
        error ? reject(new Error('Programs not listed', { cause: error })) : resolve(out),
    )
  })

/** Whether the browser that opens addresses is closed. False when nobody can tell, and off the Mac. */
export async function browserClosed(
  browserPath: () => Promise<string>,
  running: () => Promise<string> = programs,
  platform = process.platform,
) {
  if (platform !== 'darwin') return false
  try {
    const name = basename(await browserPath())
    const inside = `/${name}/Contents/MacOS/`

    return name.endsWith('.app') && !(await running()).includes(inside)
  } catch {
    return false
  }
}

export const defaultBrowserClosed = async () => {
  const began = Date.now()
  let path = ''
  const closed = await browserClosed(async () => {
    path = (await (await import('electron')).app.getApplicationInfoForProtocol('https://')).path

    return path
  })

  console.log(`BENCH_CLOSED ${JSON.stringify({ at: began, closed, app: basename(path), ms: Date.now() - began })}`)

  return closed
}
