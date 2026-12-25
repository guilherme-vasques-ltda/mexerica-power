// The fictitious provider run-chat-latency.ts measures against: it waits, then writes a reply in
// pieces at a fixed pace, and notes when it did. No model and no network beyond this computer.
import { createServer } from 'node:http'

export type ProviderTimes = { asked: number; wrote: number[] }

const now = () => performance.timeOrigin + performance.now()
const WORDS = 'medir cada etapa separada mostra onde o tempo vai'.split(' ')

export async function startProvider() {
  const rounds = new Map<string, ProviderTimes>()
  const server = createServer((req, res) => {
    const query = new URL(req.url ?? '/', 'http://provider').searchParams
    const round = query.get('round') ?? ''
    const pieces = Number(query.get('pieces'))
    const times: ProviderTimes = { asked: now(), wrote: [] }
    // On the clock, so a late timer does not slow the pieces after it.
    const due = (n: number) =>
      times.asked + Number(query.get('wait')) + (n - 1) * Number(query.get('every'))
    const write = (n: number) => {
      times.wrote.push(now())
      res.write(`${round}p${String(n)} ${WORDS[n % WORDS.length] ?? ''} `)
      if (n === pieces) res.end()
      else setTimeout(() => write(n + 1), Math.max(0, due(n + 1) - now()))
    }

    rounds.set(round, times)
    req.socket.setNoDelay(true)
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
    res.flushHeaders()
    setTimeout(() => write(1), due(1) - now())
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()

  if (!address || typeof address === 'string') throw new Error('The provider has no port')

  return {
    url: `http://127.0.0.1:${String(address.port)}`,
    round: (name: string) => rounds.get(name),
    close: () => server.close(),
  }
}
