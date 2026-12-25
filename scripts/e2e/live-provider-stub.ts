// Gemini Live and GPT-Live on this computer: they take any key, hear real sound and answer with a
// tone. Run with bun on port 443, with a certificate the app trusts, while the names point here.
import { appendFileSync } from 'node:fs'

const [cert, key, log] = process.argv.slice(2)
const HEARD = 'E2E spoken request'
const ANSWER = 'E2E spoken answer'
/** The app takes any sound above silence as sent; speech has to be louder than the room. */
const LOUD = 0.0005
const RATE = 24_000
/** Three seconds, in tenths. */
const ANSWER_PARTS = 30

type Provider = 'gemini_live' | 'openai_live'

const note = (provider: Provider | null, event: string, value: unknown = null) =>
  appendFileSync(log, `${JSON.stringify({ at: Date.now(), provider, event, value })}\n`)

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

type Session = { provider: Provider; packets: number; loud: number; quiet: number; answers: number }
type Message = {
  type?: string
  audio?: string
  setup?: unknown
  realtimeInput?: { audio?: { data: string } }
}

/** Each provider's own words for the same few things. */
const WIRE = {
  gemini_live: {
    starts: (message: Message) => message.setup !== undefined,
    sound: (message: Message) => message.realtimeInput?.audio?.data,
    ready: { setupComplete: {} },
    heard: { serverContent: { inputTranscription: { text: HEARD } } },
    answer: { serverContent: { outputTranscription: { text: ANSWER } } },
    speak: (data: string) => ({
      serverContent: {
        modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data } }] },
      },
    }),
    end: { serverContent: { turnComplete: true } },
  },
  openai_live: {
    starts: (message: Message) => message.type === 'session.start',
    sound: (message: Message) =>
      message.type === 'session.input_audio.append' ? message.audio : undefined,
    ready: { type: 'session.started' },
    heard: { type: 'session.input_transcript.delta', delta: HEARD },
    answer: { type: 'session.output_transcript.delta', delta: ANSWER },
    speak: (delta: string) => ({ type: 'session.output_audio.delta', delta }),
    end: null,
  },
}

Bun.serve<Session>({
  port: 443,
  hostname: '127.0.0.1',
  tls: { cert: Bun.file(cert), key: Bun.file(key) },
  async fetch(request, server) {
    const { hostname, pathname } = new URL(request.url)
    const provider = hostname === 'api.openai.com' ? 'openai_live' : 'gemini_live'

    if (pathname.endsWith('/auth_tokens')) {
      note(provider, 'token')

      return Response.json({ name: 'auth_tokens/e2e' })
    }
    if (pathname === '/v1/models') return Response.json({ data: [] })
    if (server.upgrade(request, { data: { provider, packets: 0, loud: 0, quiet: 0, answers: 0 } }))
      return
    note(provider, 'unknown', pathname)

    return new Response(null, { status: 404 })
  },
  websocket: {
    open: ({ data }) => note(data.provider, 'open'),
    close: ({ data }) => note(data.provider, 'close'),
    async message(socket, raw) {
      const message = JSON.parse(String(raw)) as Message
      const say = (value: unknown) => socket.send(JSON.stringify(value))
      const session = socket.data
      const { provider } = session
      const wire = WIRE[provider]

      if (wire.starts(message)) {
        note(provider, 'setup')
        say(wire.ready)
      }
      const data = wire.sound(message)

      if (!data) return
      const level = loudness(data)

      if (session.packets++ === 0) note(provider, 'sound')
      if (level > LOUD) {
        session.loud++
        session.quiet = 0
      } else session.quiet++
      if (session.packets % 50 === 0)
        note(provider, 'level', { packets: session.packets, loud: session.loud, level })
      // The first answer comes while the person still talks, the next ones after they stop.
      if (session.loud < 5 || (session.answers > 0 && session.quiet < 10)) return
      session.loud = 0
      session.answers++
      note(provider, 'heard', level)
      say(wire.heard)
      say(wire.answer)
      // All at once, as the real ones do: the app has to keep it until it is spoken.
      for (let part = 0; part < ANSWER_PARTS; part++) say(wire.speak(tone(part)))
      if (wire.end) say(wire.end)
      note(provider, 'answered')
    },
  },
})
note(null, 'listening')
