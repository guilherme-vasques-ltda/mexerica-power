/**
 * Where a space's bytes live. The disk provider stores them under the server's folder; a bucket
 * provider (later) signs links so the server stays out of the way. A key is made of ids alone.
 */
export type BotStorageProvider = {
  readonly kind: 'local' | 's3' | 'managed' | 'device'
  /** Stores exactly `size` bytes from the stream, or throws and keeps nothing. */
  /** `signal` stops the write, and a write it stopped publishes nothing. */
  write(
    key: string,
    body: ReadableStream<Uint8Array>,
    size: number,
    signal?: AbortSignal,
  ): Promise<{ sha256: string }>
  /** The stored bytes, or null when the object is gone. */
  read(key: string): Promise<{ body: ReadableStream<Uint8Array>; size: number } | null>
  /** Removes the object; a missing one is not an error. */
  remove(key: string): Promise<void>
  /** Throws when the bytes may not be reached now, before anything about the file is marked. */
  reachable?(): Promise<void>
}

export class StorageSizeError extends Error {
  constructor() {
    super('the body does not match the declared size')
  }
}
