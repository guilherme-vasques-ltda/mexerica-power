// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { spawn } from 'node:child_process'
import { join } from 'node:path'

import { availableRuntimeProgram } from '../../mexerica/cli-host-paths.ts'

import { LocalDownloadStream } from './download-stream.ts'
import { LocalFileStream } from './file-stream.ts'
import { LocalStream } from './local-stream.ts'
import { LocalUploadStream } from './upload-stream.ts'

import type { LocalRuntimeState } from './controller-types.ts'
import type { RunningRuntime } from './openab-process.ts'
import type { LocalAgentProvider } from './providers.ts'
import type { ChildProcess } from 'node:child_process'

/** Only the locally bundled downloader runs; the peer cannot supply a program, argv or env. */
export class LocalAttachmentStream extends LocalStream {
  private child?: ChildProcess

  static open(
    state: LocalRuntimeState,
    bundle: string,
    instanceId?: string,
  ): LocalAttachmentStream | null {
    const workspace =
      instanceId === undefined
        ? state.workspace
        : state.instances?.find((instance) => instance.instanceId === instanceId)?.workspace
    const program = workspace && availableRuntimeProgram(bundle, 'attachment-job.mjs')

    return workspace && program ? new LocalAttachmentStream(workspace, program) : null
  }

  private readonly workspace: string
  private readonly program: string

  constructor(workspace: string, program: string) {
    super()
    this.workspace = workspace
    this.program = program
  }

  send(input: string): void {
    if (this.readyState !== 1 || this.child) return
    if (input.length > 1_048_576) return this.close()
    let files: unknown

    try {
      const request: unknown = JSON.parse(input)

      if (!request || typeof request !== 'object' || !('files' in request)) return this.close()
      files = request.files
      if (
        !Array.isArray(files) ||
        files.length > 100 ||
        !files.every((value: unknown) => {
          if (!value || typeof value !== 'object') return false
          const file = value as Record<string, unknown>

          return (
            typeof file.name === 'string' &&
            typeof file.url === 'string' &&
            typeof file.size === 'number' &&
            Number.isSafeInteger(file.size) &&
            file.size >= 0 &&
            // data: carries a secret typed into the secure input card.
            ['http:', 'https:', 'data:'].includes(new URL(file.url).protocol)
          )
        })
      )
        return this.close()
    } catch {
      return this.close()
    }
    const program = availableRuntimeProgram(this.program)

    if (!program) return this.close()
    const child = spawn(
      process.execPath,
      [program, '--local-root', join(this.workspace, '.mexerica-attachments')],
      {
        env: {
          ELECTRON_RUN_AS_NODE: '1',
          SystemRoot: process.env.SystemRoot,
        },
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
        timeout: 120_000,
      },
    )

    this.child = child
    let output = ''

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      output += chunk
      if (output.length > 64 * 1024) this.close()
    })
    child.on('error', () => this.close())
    child.stdin.on('error', () => this.close())
    child.on('close', () => {
      if (this.readyState !== 1) return
      // A failed run still says why on stdout; only silence is a bare failure.
      if (output) this.emit('message', { data: output })
      this.close()
    })
    child.stdin.end(
      JSON.stringify({
        files,
        secret: files.some((file) => new URL(file.url).protocol === 'data:'),
      }),
    )
  }

  protected override release(): void {
    this.child?.kill()
  }
}

/** Desktop and CLI hosts share exactly the same fixed-program file operations. */
export function localFileConnectors(
  state: () => LocalRuntimeState,
  bundle: string,
  runtime: (provider: LocalAgentProvider, instanceId?: string) => RunningRuntime | null,
) {
  return {
    connectUpload: () => new LocalUploadStream(),
    connectDownload: () => new LocalDownloadStream(),
    connectAttachments: (instanceId?: string) =>
      LocalAttachmentStream.open(state(), bundle, instanceId),
    connectFile: (instanceId?: string, provider?: LocalAgentProvider) =>
      LocalFileStream.open(
        state(),
        instanceId,
        provider && runtime(provider, instanceId)?.sessionHomesRoot,
      ),
  }
}
