// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { spawn } from 'node:child_process'

import {
  RUNTIME_FILE_OUTPUT_MAX,
  RUNTIME_FILE_PROGRAM,
} from '../../../../backend/src/lib/claude-code-preview/runtime-file-program.ts'

import { moveFolderReply } from '../mexerica/conversation-move/folder.ts'

import type { LocalRuntimeState } from './controller-types.ts'
import type { SocketEvent, SocketLike } from './tunnel-client.ts'
import type { ChildProcess } from 'node:child_process'

/** A bounded, read-only operation on the existing authenticated device tunnel. */
export class LocalFileStream implements SocketLike {
  readyState = 0
  private child?: ChildProcess
  private readonly listeners = new Map<string, Set<(event: SocketEvent) => void>>()

  private readonly workspace: string
  private readonly sessionHomesRoot: string

  /** Rooted at that instance's own workspace, or the default agent's; none for an unknown instance. */
  static open(
    state: LocalRuntimeState,
    instanceId?: string,
    sessionHomesRoot?: string,
  ): LocalFileStream | null {
    const workspace =
      instanceId === undefined
        ? state.workspace
        : state.instances?.find((instance) => instance.instanceId === instanceId)?.workspace

    return workspace ? new LocalFileStream(workspace, sessionHomesRoot) : null
  }

  constructor(workspace: string, sessionHomesRoot = '') {
    this.workspace = workspace
    this.sessionHomesRoot = sessionHomesRoot
    queueMicrotask(() => {
      if (this.readyState !== 0) return
      this.readyState = 1
      this.emit('open', {})
    })
  }

  addEventListener(type: string, listener: (event: SocketEvent) => void): void {
    const set = this.listeners.get(type) ?? new Set()

    set.add(listener)
    this.listeners.set(type, set)
  }

  send(input: string): void {
    if (this.readyState !== 1 || this.child) return
    if (input.length > 16384) return this.close()
    let request: {
      path?: unknown
      action?: unknown
      sessionId?: unknown
      sessionHomeEpoch?: unknown
      url?: unknown
      size?: unknown
      sha256?: unknown
      secret?: unknown
      area?: unknown
    }

    try {
      request = JSON.parse(input)
      if (!request || typeof request !== 'object') return this.close()
    } catch {
      return this.close()
    }
    // Mexerica (MEP-1018, MEP-1314): the folder a conversation moving in works in here.
    const moving = moveFolderReply(request)

    if (moving)
      return void moving.then((data) => {
        if (this.readyState !== 1) return
        this.emit('message', { data })
        this.close()
      })
    const child = spawn(process.execPath, ['--input-type=module', '-e', RUNTIME_FILE_PROGRAM], {
      env: {
        ELECTRON_RUN_AS_NODE: '1',
        SystemRoot: process.env.SystemRoot,
        MEXERICA_SESSION_HOMES_ROOT: this.sessionHomesRoot,
      },
      stdio: ['pipe', 'pipe', 'ignore'],
      // An upload of a file too large to preview takes longer than a read.
      timeout:
        request.action === 'upload' || request.action === 'import' || request.action === 'manifest'
          ? 110_000
          : 10_000,
    })

    this.child = child
    let output = ''

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      output += chunk
      if (output.length > RUNTIME_FILE_OUTPUT_MAX) this.close()
    })
    child.on('error', () => this.close())
    child.stdin.on('error', () => this.close())
    child.on('close', () => {
      if (this.readyState !== 1) return
      this.emit('message', { data: output })
      this.close()
    })
    child.stdin.end(
      JSON.stringify({
        path: request.path,
        action: request.action,
        sessionId: request.sessionId,
        sessionHomeEpoch: request.sessionHomeEpoch,
        url: request.url,
        size: request.size,
        sha256: request.sha256,
        // A read of a value the secure input card saved, which must end at such a file.
        secret: request.secret === true ? true : undefined,
        area: request.area === 'home' ? 'home' : undefined,
        workspace: this.workspace,
      }),
    )
  }

  close(): void {
    if (this.readyState === 3) return
    this.readyState = 3
    this.child?.kill()
    this.emit('close', { code: 1000 })
    this.listeners.clear()
  }

  private emit(type: string, event: SocketEvent): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
}
