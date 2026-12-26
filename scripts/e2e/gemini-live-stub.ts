// Gemini Live on this computer: it takes any key, hears real sound and answers with a tone. Run with
// bun on port 443, with a certificate the app trusts, while the provider's name points here.
import { appendFileSync } from 'node:fs'

const [cert, key, log] = process.argv.slice(2)
const HEARD = 'E2E spoken request'
const ANSWER = 'E2E spoken answer'
/** The app takes any sound above silence as sent; speech has to be louder than the room. */
const LOUD = 0.0005
const RATE = 24_000

const note = (event: string, value: unknown = null) =>
  appendFileSync(log, `${JSON.stringify({ at: Date.now(), event, value })}\n`)

/** A tenth of a second of a tone, as 16-bit samples. */
function tone(part: number): string {
  const samples = new Int16Array(RATE / 10)

  for (let index = 0; index < samples.length; index++)
    samples[index] = 9000 * Math.sin((2 * Math.PI * 440 * (part * samples.length + index)) / RATE)

  return Buffer.from(samples.buffer).toString('base64')
}

function loudness(data: string): number {
  const bytes = Buffer.from(data, 'base64')
  let energy = 0

  for (let index = 0; index + 1 < bytes.length; index += 2)
    energy += (bytes.readInt16LE(index) / 32_768) ** 2

  return energy / Math.max(1, bytes.length / 2)
}

type Session = { packets: number; loud: number; answered: boolean }

Bun.serve<Session>({
  port: 443,
  hostname: '127.0.0.1',
  tls: { cert: Bun.file(cert), key: Bun.file(key) },
  async fetch(request, server) {
    const { pathname } = new URL(request.url)

    if (pathname.endsWith('/auth_tokens')) {
      note('token')

      return Response.json({ name: 'auth_tokens/e2e' })
    }
    if (server.upgrade(request, { data: { packets: 0, loud: 0, answered: false } })) return
    note('unknown', pathname)

    return new Response(null, { status: 404 })
  },
  websocket: {
    open: () => note('open'),
    close: () => note('close'),
    async message(socket, raw) {
      const message = JSON.parse(String(raw)) as {
        setup?: unknown
        realtimeInput?: { audio?: { data: string } }
      }
      const say = (value: unknown) => socket.send(JSON.stringify(value))
      const session = socket.data

      if (message.setup) {
        note('setup')
        say({ setupComplete: {} })
      }
      const data = message.realtimeInput?.audio?.data

      if (!data) return
      const level = loudness(data)

      if (session.packets++ === 0) note('sound')
      if (level > LOUD) session.loud++
      if (session.packets % 50 === 0) note('level', { packets: session.packets, loud: session.loud })
      if (session.loud < 5 || session.answered) return
      session.answered = true
      note('heard', level)
      say({ serverContent: { inputTranscription: { text: HEARD } } })
      say({ serverContent: { outputTranscription: { text: ANSWER } } })
      for (let part = 0; part < 20; part++) {
        say({
          serverContent: {
            modelTurn: {
              parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: tone(part) } }],
            },
          },
        })
        await Bun.sleep(100)
      }
      say({ serverContent: { turnComplete: true } })
      note('answered')
    },
  },
})
note('listening')
