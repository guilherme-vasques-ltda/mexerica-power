import { createHash } from 'node:crypto'
import { mkdir, open, readFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'

export type SendStatus = 'not-sent' | 'unconfirmed'
type Scope = { server: string; account: string }

function missing(error: unknown) {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

async function syncDirectory(path: string) {
  const directory = await open(path, 'r')

  try {
    await directory.sync()
  } finally {
    await directory.close()
  }
}

export function createSendJournal(root: string, scope: Scope) {
  const name = createHash('sha256')
    .update(JSON.stringify([scope.server, scope.account]))
    .digest('hex')
  const file = join(root, name)

  return {
    async begin() {
      await mkdir(root, { recursive: true, mode: 0o700 })
      const marker = await open(file, 'wx', 0o600)

      try {
        await marker.writeFile('ready')
        await marker.sync()
      } finally {
        await marker.close()
      }
      await syncDirectory(root)
    },
    async beforeBody() {
      const marker = await open(file, 'r+')

      try {
        await marker.write('maybe', 0, 'utf8')
        await marker.sync()
      } finally {
        await marker.close()
      }
    },
    async remaining(): Promise<SendStatus | null> {
      try {
        return (await readFile(file, 'utf8')) === 'ready' ? 'not-sent' : 'unconfirmed'
      } catch (error) {
        if (missing(error)) return null
        throw error
      }
    },
    async dismiss() {
      try {
        await unlink(file)
        await syncDirectory(root)
      } catch (error) {
        if (!missing(error)) throw error
      }
    },
  }
}
