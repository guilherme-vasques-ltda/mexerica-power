import type { SocketEvent, SocketLike } from './tunnel-streams.ts'

type Listener = (event: SocketEvent) => void

/** A device tunnel stream answered in this process: it opens on the next microtask. */
export abstract class LocalStream implements SocketLike {
  readyState = 0
  private readonly listeners = new Map<string, Set<Listener>>()

  constructor() {
    queueMicrotask(() => {
      if (this.readyState !== 0) return
      this.readyState = 1
      this.emit('open', {})
    })
  }

  addEventListener(type: string, listener: Listener): void {
    const listeners = this.listeners.get(type) ?? new Set<Listener>()

    listeners.add(listener)
    this.listeners.set(type, listeners)
  }

  abstract send(data: string): void

  close(): void {
    if (this.readyState === 3) return
    this.readyState = 3
    this.release()
    this.emit('close', { code: 1000 })
    this.listeners.clear()
  }

  /** Lets go of what the stream holds, once, before listeners hear it closed. */
  protected release(): void {}

  protected emit(type: string, event: SocketEvent): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
}
