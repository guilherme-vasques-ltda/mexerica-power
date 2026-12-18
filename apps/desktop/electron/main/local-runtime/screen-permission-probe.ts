// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'

export function screenPermission(binary: string, request: boolean): Promise<boolean> {
  return new Promise((resolve) => {
    const id = randomUUID()
    const timeout = request ? 30_000 : 1_500
    const child = execFile(
      binary,
      ['--pid-input'],
      { timeout, maxBuffer: 4096 },
      (error, stdout) => {
        if (error) return resolve(false)
        try {
          const reply = JSON.parse(stdout) as { id?: unknown; ok?: unknown; version?: unknown }

          return resolve(reply.version === 1 && reply.id === id && reply.ok === true)
        } catch {
          return resolve(false)
        }
      },
    )

    child.stdin?.on('error', () => resolve(false))
    // The helper reads a closed stdin as a cancel (mac-screen-host.swift, pidCancelled), so it
    // stays open until the helper answers; the helper exits after its one reply.
    child.stdin?.write(
      `${JSON.stringify({
        version: 1,
        id,
        deadline: Date.now() + timeout,
        operation: request ? 'requestScreenPermission' : 'screenPermission',
      })}\n`,
    )
  })
}
