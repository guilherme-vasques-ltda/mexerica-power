// Throwaway: a real model, elsewhere, takes the turns of Skyberga's own conversation. This Mac only
// runs the tools it calls. No key or sign-in is here: ia.json has an address and a public key.
import { createHash, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { mcp, reporting, toolsServer } from './fixture-mcp.mjs'

const file = join(import.meta.dirname, 'ia.json')
const link = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
const keyFile = '/tmp/ia-mac-key.json'
const sessions = new Map()
const cancelled = new Set()
let count = 0

const pair = () => JSON.parse(readFileSync(keyFile, 'utf8'))

/** Made once per Mac by the scenario, before any agent starts. */
export function makeKey(write) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const spki = publicKey.export({ type: 'spki', format: 'der' }).toString('base64')

  write(keyFile, JSON.stringify({ spki, pem: privateKey.export({ type: 'pkcs8', format: 'pem' }) }))

  return createHash('sha256').update(spki).digest('hex').slice(0, 16)
}

export async function post(message) {
  const { spki, pem } = pair()
  const n = (count = Math.max(count + 1, Date.now()))
  const body = JSON.stringify({ ...message, n })

  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(link.url, {
        method: 'POST',
        headers: { 'x-key': spki, 'x-sig': sign(null, Buffer.from(body), pem).toString('base64') },
        body,
        signal: AbortSignal.timeout(60_000),
      })
      const { reply, sig } = await response.json()
      const key = createPublicKey({ key: Buffer.from(link.key, 'base64'), type: 'spki', format: 'der' })

      if (!verify(null, Buffer.from(reply), key, Buffer.from(sig, 'base64'))) throw new Error('unsigned')
      const answer = JSON.parse(reply)

      if (answer.n !== n) throw new Error('another answer')

      return answer
    } catch (error) {
      if (attempt >= 15) throw error
      await new Promise((done) => setTimeout(done, 500 * (attempt + 1)))
    }
  }
}

export const brainSession = (sessionId, params) => sessions.set(sessionId, params._meta ?? {})
export const brainCancel = (sessionId) => cancelled.add(sessionId)

export async function brainFor({ sessionId, text, send, log }) {
  const meta = sessions.get(sessionId) ?? {}

  if (!link || !(JSON.stringify(meta) + text).includes('<skyberga_role>')) return null
  cancelled.delete(sessionId)
  const system =
    meta.systemPrompt?.append ??
    meta['ai.nuphos/codex']?.developerInstructions ??
    meta['ai.nuphos/session']?.systemPrompt ??
    ''
  const listed = await mcp(toolsServer(sessionId), {}, 'tools/list', {})
  console.error('TOOL_BYTES', Buffer.byteLength(JSON.stringify(listed.message.result?.tools ?? [])))
  const id = `${sessionId}:${String(Date.now())}`
  const note = (entry) => log({ sessionId, at: Date.now(), ...entry })
  const step = reporting(send)

  note({ event: 'ia-turn', id })
  await post({ op: 'turn', id, system, text, tools: listed.message.result?.tools ?? [] })
  for (;;) {
    if (cancelled.has(sessionId)) {
      await post({ op: 'cancel', id })
      note({ event: 'ia-end', id, cancelled: true })

      return { stopReason: 'cancelled' }
    }
    const { command } = await post({ op: 'poll', id })

    if (!command) continue
    if (command.kind === 'say') {
      send({
        method: 'session/update',
        params: {
          sessionId,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: command.text } },
        },
      })
      note({ event: 'ia-end', id, text: command.text })

      return { stopReason: 'end_turn' }
    }
    const began = Date.now()

    note({ event: 'ia-call', id, name: command.name, args: command.args })
    const allowed = command.name === 'skyberga_steps' && (command.args.steps ?? []).every((s) => {
      if (s.action === 'open_url') return /^http:\/\/(chamados|conversas|escola|loja|clima|biblioteca)\.test:8099(\/|$)/.test(s.url)
      if (['open_app', 'switch_app'].includes(s.action)) return /^(TextEdit|Safari|Finder|EditordeTexto|Editor de Texto)$/i.test(s.app)
      return !s.ends || s.ends === 'send'
    })
    const message = !allowed ? { error: { message: 'Disposable test: only local screen tasks are available.' } } : await step(sessionId, command.name, command.args).catch((error) => ({
      error: { message: String(error) },
    }))
    const result = message.result ?? message.error

    note({ event: 'ia-result', id, name: command.name, ms: Date.now() - began, result })
    await post({ op: 'result', id, ms: Date.now() - began, result })
  }
}
