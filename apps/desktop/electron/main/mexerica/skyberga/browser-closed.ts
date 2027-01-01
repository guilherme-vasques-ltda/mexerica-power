// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFile } from 'node:child_process'
import { basename, win32 } from 'node:path'

/** The programs running now, by path on Mac or executable name on Windows. */
const programs = (platform: 'darwin' | 'win32') =>
  new Promise<string>((resolve, reject) => {
    const windows = platform === 'win32'

    execFile(
      windows
        ? win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tasklist.exe')
        : '/bin/ps',
      windows ? ['/FO', 'CSV', '/NH'] : ['-axo', 'comm='],
      { encoding: 'utf8', timeout: 2000, maxBuffer: 1024 * 1024, windowsHide: true },
      (error, out) =>
        error ? reject(new Error('Programs not listed', { cause: error })) : resolve(out),
    )
  })

/** Whether the browser that opens addresses is closed. False when nobody can tell. */
export async function browserClosed(
  browserPath: () => Promise<string>,
  running?: () => Promise<string>,
  platform = process.platform,
) {
  if (platform !== 'darwin' && platform !== 'win32') return false
  try {
    const path = await browserPath()
    const getPrograms = running ?? (() => programs(platform))

    if (platform === 'win32') {
      const name = win32.basename(path).toLowerCase()

      if (!name.endsWith('.exe')) return false
      const list = [...(await getPrograms()).matchAll(/^"([^"\r\n]+)","[0-9]+",/gmu)]

      return list.length > 0 && !list.some(([, image]) => image?.toLowerCase() === name)
    }
    const name = basename(path)
    const inside = `/${name}/Contents/MacOS/`

    return name.endsWith('.app') && !(await getPrograms()).includes(inside)
  } catch {
    return false
  }
}

export const defaultBrowserClosed = () =>
  browserClosed(
    async () =>
      (await (await import('electron')).app.getApplicationInfoForProtocol('https://')).path,
  )
