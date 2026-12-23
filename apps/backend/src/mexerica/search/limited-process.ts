// A file from anyone is read in a process of its own (MEP-892): one made to exhaust memory or time
// ends that process, never the server. It is given no environment variables.
import { readFileSync } from 'node:fs'

/**
 * Bun reserves many times the memory it uses, so a low `ulimit -v` ends it on good files too. The
 * memory in use is watched from here instead; this one only stops a runaway. `ulimit -d` counts only
 * what it can write to, and holds the memory even while this server is too busy to watch.
 */
const ADDRESS_SPACE_KB = 64 * 1024 * 1024
const MEMORY_CHECK_MS = 20

// Each limit in its own call: some shells take only one per call. One that fails reads nothing, and
// so does a system without /proc, where the memory cannot be watched. Should the machine run out of
// memory, the system ends this process before any other.
const LIMITED =
  '[ -r /proc/self/status ] && echo 1000 > /proc/self/oom_score_adj && ulimit -v "$1" && ulimit -d 600000 && ulimit -t "$2" && ulimit -c 0 && shift 2 && exec nice -n 10 "$@"'

/** `memoryKb` is the memory in use, not what the process reserves. */
export type ProcessLimits = { memoryKb: number; cpuSeconds: number; wallMs: number }

/** The memory a process uses, swapped out included; 0 once it ended. */
function memoryKbOf(pid: number): number {
  try {
    const status = readFileSync(`/proc/${pid}/status`, 'utf8')

    return [...status.matchAll(/^Vm(?:RSS|Swap):\s+(\d+) kB$/gmu)].reduce(
      (sum, [, kb]) => sum + Number(kb),
      0,
    )
  } catch {
    return 0
  }
}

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
      String(ADDRESS_SPACE_KB),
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

  const watch = setInterval(() => {
    if (memoryKbOf(child.pid) > limits.memoryKb) child.kill('SIGKILL')
  }, MEMORY_CHECK_MS)

  try {
    const answer = await boundedBytes(child.stdout, maxAnswerBytes)

    if (answer && (await child.exited) === 0) return JSON.parse(Buffer.from(answer).toString()) as T
  } catch {
    // An answer cut short is no answer.
  } finally {
    clearInterval(watch)
    child.kill('SIGKILL')
  }
  throw new ReaderStopped('The file reader stopped')
}
