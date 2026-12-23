// A file from anyone is read in a process of its own (MEP-892): one made to exhaust memory or time
// ends that process, never the server. It is given no environment variables.

// Each limit in its own call: some shells take only one per call. One that fails reads nothing.
const LIMITED = 'ulimit -v "$1" && ulimit -t "$2" && ulimit -c 0 && shift 2 && exec nice -n 10 "$@"'

export type ProcessLimits = { memoryKb: number; cpuSeconds: number; wallMs: number }

/** The stream's bytes, or null past `max`. */
export async function boundedBytes(
  stream: ReadableStream<Uint8Array>,
  max: number,
): Promise<Uint8Array | null> {
  const chunks: Uint8Array[] = []
  let total = 0

  for await (const chunk of stream) {
    total += chunk.byteLength
    if (total > max) return null
    chunks.push(chunk)
  }

  return Buffer.concat(chunks)
}

/** The process ended without an answer, which says nothing about the file: it may be read again. */
export class ReaderStopped extends Error {}

/** The JSON a worker prints about the bytes it is given; throws ReaderStopped when it gives none. */
export async function readLimited<T>(
  worker: string,
  args: readonly number[],
  bytes: Uint8Array,
  limits: ProcessLimits,
  maxAnswerBytes: number,
  signal?: AbortSignal,
): Promise<T> {
  const child = Bun.spawn(
    [
      'sh',
      '-c',
      LIMITED,
      'sh',
      String(limits.memoryKb),
      String(limits.cpuSeconds),
      process.execPath,
      worker,
      ...args.map(String),
    ],
    {
      env: {},
      stdin: bytes,
      stdout: 'pipe',
      stderr: 'ignore',
      timeout: limits.wallMs,
      killSignal: 'SIGKILL',
      signal,
    },
  )

  try {
    const answer = await boundedBytes(child.stdout, maxAnswerBytes)

    if (answer && (await child.exited) === 0) return JSON.parse(Buffer.from(answer).toString()) as T
  } catch {
    // An answer cut short is no answer.
  } finally {
    child.kill('SIGKILL')
  }
  throw new ReaderStopped('The file reader stopped')
}
