// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { say, silenceConsole } from './quiet'
import { Bridge } from './server'
import { serve, type Listen } from './listen'
import { codec, connectWhatsApp } from './whatsapp'

const MIN_TOKEN_LENGTH = 32
const TALLY_MS = 10 * 60_000

/** Only an owner-only unix socket: the bridge never listens on a network port. */
export function parseListen(value: string): Listen {
  if (!value.startsWith('unix:')) throw new Error('use unix:/absolute/path')
  const path = value.slice('unix:'.length)

  if (!path.startsWith('/')) throw new Error('the unix socket path must be absolute')

  return { unix: path }
}

/** The bridge runs only where the server's WhatsApp area is on (`MEXERICA_WHATSAPP=true`). */
export function whatsappEnabled(env: Record<string, string | undefined>): boolean {
  return env.MEXERICA_WHATSAPP === 'true'
}

function main(): void {
  silenceConsole()
  if (!whatsappEnabled(process.env)) {
    say('MEXERICA_WHATSAPP is not true; not starting')
    process.exit(0)
  }
  const token = process.env.MEXERICA_WHATSAPP_BRIDGE_TOKEN ?? ''

  if (token.length < MIN_TOKEN_LENGTH) {
    throw new Error(
      `MEXERICA_WHATSAPP_BRIDGE_TOKEN must have at least ${MIN_TOKEN_LENGTH} characters`,
    )
  }
  const listen = parseListen(
    process.env.MEXERICA_WHATSAPP_BRIDGE_LISTEN ?? 'unix:/run/mexerica-whatsapp/bridge.sock',
  )
  const bridge = new Bridge(token, connectWhatsApp, codec)
  serve(bridge, listen)
  say('listening (unix socket)')
  setInterval(() => {
    const line = bridge.accounts.tally.take()

    if (line) say(`last 10 min: ${line}`)
  }, TALLY_MS).unref()

  const shutdown = () => {
    void bridge.accounts.stopAll().finally(() => process.exit(0))
  }

  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)
}

if (import.meta.main) main()
