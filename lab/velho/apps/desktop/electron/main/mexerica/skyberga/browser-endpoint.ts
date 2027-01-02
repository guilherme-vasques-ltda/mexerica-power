// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

export type ProcessRow = { pid: number; parent: number; command: string }
export type Endpoint = { profile: string; port: number; socketPath: string }
export type BrowserProof = (root: string, pid: number, parent: number) => Endpoint | null

export const proveChromeEndpoint: BrowserProof = (root, pid, parent) => {
  try {
    if (!Number.isSafeInteger(pid) || pid <= 1) return null
    const row = execFileSync('/bin/ps', ['-ww', '-p', String(pid), '-o', 'ppid=,command='], {
      encoding: 'utf8',
      timeout: 500,
      maxBuffer: 64 * 1024,
    }).trim()
    const [parentField, ...command] = row.split(/\s+/)
    const executable = command.join(' ')

    if (
      Number(parentField) !== parent ||
      !executable.includes('/Google Chrome.app/Contents/MacOS/Google Chrome ')
    )
      return null

    const flags = command.filter((arg) => arg.startsWith('--user-data-dir='))
    const candidate = flags[0]?.slice('--user-data-dir='.length)

    if (flags.length !== 1 || !candidate?.startsWith(root + '/')) return null
    const profile = realpathSync(candidate)

    if (profile !== candidate || !profile.startsWith(root + '/')) return null
    const endpoint = join(profile, 'DevToolsActivePort')
    const stat = lstatSync(endpoint)

    if (!stat.isFile() || stat.size > 256) return null
    const fields = readFileSync(endpoint, 'utf8').trim().split('\n')
    const [rawPort, socketPath] = fields
    const port = Number(rawPort)

    if (
      !/^\d{1,5}$/.test(rawPort ?? '') ||
      port <= 0 ||
      port > 65535 ||
      !socketPath ||
      !/^\/devtools\/browser\/[a-f0-9-]+$/.test(socketPath) ||
      fields.length !== 2
    )
      return null
    const rows = execFileSync(
      '/usr/sbin/lsof',
      ['-a', '-p', String(pid), '-nP', '-iTCP:' + String(port), '-sTCP:LISTEN', '-Fn'],
      { encoding: 'utf8', timeout: 500, maxBuffer: 16 * 1024 },
    )
    const sockets = rows.split('\n').filter((line) => line.startsWith('n'))

    return sockets.length &&
      sockets.every(
        (line) => line === 'n127.0.0.1:' + String(port) || line === 'n[::1]:' + String(port),
      )
      ? { profile, port, socketPath }
      : null
  } catch {
    return null
  }
}
export async function listProcesses(): Promise<ProcessRow[]> {
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const { stdout } = await promisify(execFile)('/bin/ps', ['-axo', 'pid=,ppid=,command='], {
    maxBuffer: 8 * 1024 * 1024,
    timeout: 500,
  })

  return stdout.split('\n').flatMap((line) => {
    const [pid, parent, ...args] = line.trim().split(/\s+/)

    if (!pid || !parent || !args.length || !/^\d+$/.test(pid) || !/^\d+$/.test(parent)) return []

    return [{ pid: Number(pid), parent: Number(parent), command: args.join(' ') }]
  })
}
