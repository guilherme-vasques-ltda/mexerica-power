import { unavailable } from './bindings.ts'

export async function boxWorkerJoin(input: AsyncIterable<Uint8Array>) {
  let line = ''

  for await (const chunk of input) {
    if (line.length + chunk.byteLength > 512) throw unavailable()
    line += Buffer.from(chunk).toString('latin1')
  }
  if (!/^nbj_[\w-]{43}\r?\n?$/u.test(line)) throw unavailable()

  return line.trimEnd()
}
