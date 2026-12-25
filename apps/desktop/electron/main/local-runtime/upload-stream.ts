import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'

import { collectEntries } from '../../fileTransfer/local-entries.ts'
import { uploadEntriesIndividually } from '../../fileTransfer/upload-entries.ts'
import { isOpenedVaultFile } from '../../mexerica/vault-masks.ts'

import { LocalStream } from './local-stream.ts'

import type { PostTransfer } from '../../fileTransfer/types.ts'

/** The uploader's create/finalize calls travel on this authenticated stream.
 * Signed URLs never leave the trusted uploader/backend pair. No local login
 * is borrowed: the backend owns the requesting conversation's transfer scope. */
export class LocalUploadStream extends LocalStream {
  private started = false
  private readonly abort = new AbortController()
  private reply?: (value: unknown) => void

  private readonly upload: typeof uploadEntriesIndividually

  constructor(upload = uploadEntriesIndividually) {
    super()
    this.upload = upload
  }

  send(raw: string): void {
    if (this.readyState !== 1 || raw.length > 16384) return
    try {
      const message = JSON.parse(raw)

      if (this.reply) {
        const reply = this.reply

        this.reply = undefined
        reply(message)
      } else if (!this.started && typeof message.path === 'string') {
        this.started = true
        void this.run(message.path)
      }
    } catch {
      this.fail('invalid_request')
    }
  }

  private readonly post: PostTransfer = <T>(
    _team: string,
    _session: string | undefined,
    suffix: string,
    body?: unknown,
  ): Promise<T> =>
    new Promise((resolve, reject) => {
      if (this.readyState !== 1) return reject(new Error('Upload closed'))
      this.reply = (value) => {
        const response = value as { result?: unknown; error?: string }

        if (response.error) reject(new Error('Transfer rejected'))
        else resolve(response.result as T)
      }
      this.emit('message', { data: JSON.stringify({ t: 'post', suffix, body }) })
    })

  private async run(input: string): Promise<void> {
    try {
      const path = input.startsWith('~/') ? join(homedir(), input.slice(2)) : input

      if (!isAbsolute(path)) return this.fail('absolute_path_required')
      if (!(await stat(path)).isFile()) return this.fail('not_a_file')
      // Mexerica: an opened Vault value never leaves this computer as a file.
      if (isOpenedVaultFile(path)) return this.fail('vault_file')
      await this.upload('', undefined, await collectEntries([path]), this.post, this.abort.signal)
      if (this.readyState !== 1) return
      this.emit('message', { data: JSON.stringify({ t: 'done' }) })
      this.close()
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code

      this.fail(
        code === 'ENOENT'
          ? 'file_not_found'
          : code === 'EACCES'
            ? 'file_unreadable'
            : 'upload_failed',
      )
    }
  }

  private fail(error: string): void {
    if (this.readyState !== 1) return
    this.emit('message', { data: JSON.stringify({ t: 'error', error }) })
    this.close()
  }

  protected override release(): void {
    this.abort.abort()
    this.reply?.({ error: 'closed' })
    this.reply = undefined
  }
}
