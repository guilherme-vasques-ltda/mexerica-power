import { randomUUID } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { safeId } from '../../src/mexerica/files/contract.ts'

import type { WebContents } from 'electron'

const pending = new Map<string, (owner: WebContents, keep: boolean) => Promise<void>>()

export async function stagePage(
  owner: WebContents,
  root: string,
  artifactId: string,
  html: Uint8Array,
  screenshot?: ArrayBuffer,
) {
  const name = safeId(artifactId)
  const id = randomUUID()
  const dir = join(root, 'pasted-attachments', id)
  const files = [join(dir, `${name}.html`)]
  const discard = () => void finishPage(owner, id, false).catch(() => {})

  await mkdir(dir, { recursive: true, mode: 0o700 })
  try {
    await writeFile(files[0]!, html)
    if (screenshot) {
      const png = join(dir, `${name}.png`)

      await writeFile(png, new Uint8Array(screenshot))
      files.push(png)
    }
    if (owner.isDestroyed()) throw new Error('Preview closed')
    owner.once('destroyed', discard)
    pending.set(id, async (sender, keep) => {
      if (sender !== owner) return
      pending.delete(id)
      owner.off('destroyed', discard)
      if (!keep) await rm(dir, { recursive: true, force: true })
    })

    return { id, files }
  } catch (error) {
    await rm(dir, { recursive: true, force: true })
    throw error
  }
}

export async function finishPage(owner: WebContents, id: string, keep: boolean) {
  await pending.get(id)?.(owner, keep)
}
