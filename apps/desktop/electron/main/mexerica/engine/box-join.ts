import { unavailable } from './bindings.ts'

export const imageOnlyUpdates = {
  wrap<S extends object>(status: () => S, instances?: (request: unknown) => Promise<unknown>) {
    const handle = async (request: unknown) => {
      if (!instances || (request as { method?: unknown } | null)?.method === 'agentUpdate')
        throw unavailable()

      return instances(request)
    }

    const report = () => {
      const current = { ...status() }

      Reflect.deleteProperty(current, 'agentUpdate')

      return current
    }

    return [report, handle] as const
  },
}

export async function boxWorkerJoin(input: AsyncIterable<Uint8Array>) {
  let line = ''

  for await (const chunk of input) {
    if (line.length + chunk.byteLength > 512) throw unavailable()
    line += Buffer.from(chunk).toString('latin1')
  }
  if (!/^nbj_[\w-]{43}\r?\n?$/u.test(line)) throw unavailable()

  return line.trimEnd()
}
