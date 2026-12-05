// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { say, silenceConsole } from './quiet'
import { Bridge } from './server'
import { serve, type Listen } from './listen'
import { codec, connectWhatsApp } from './whatsapp'

const MIN_TOKEN_LENGTH = 32
const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost'])

export function parseListen(value: string, allowNetwork: boolean): Listen {
  if (value.startsWith('unix:')) {
    const path = value.slice('unix:'.length)

    if (!path.startsWith('/')) throw new Error('the unix socket path must be absolute')

    return { unix: path }
  }
  const url = new URL(value)

  if (url.protocol !== 'tcp:' || !url.port) throw new Error('use unix:/path or tcp://host:port')
  const hostname = url.hostname.replace(/^\[|\]$/g, '')

  if (!LOOPBACK.has(hostname) && !allowNetwork) {
    throw new Error('a non-loopback address needs MEXERICA_WHATSAPP_BRIDGE_ALLOW_NETWORK=true')
  }

  return { hostname, port: Number(url.port) }
}

function main(): void {
  silenceConsole()
  const token = process.env.MEXERICA_WHATSAPP_BRIDGE_TOKEN ?? ''

  if (token.length < MIN_TOKEN_LENGTH) {
    throw new Error(
      `MEXERICA_WHATSAPP_BRIDGE_TOKEN must have at least ${MIN_TOKEN_LENGTH} characters`,
    )
  }
  const listen = parseListen(
    process.env.MEXERICA_WHATSAPP_BRIDGE_LISTEN ?? 'unix:/run/mexerica-whatsapp/bridge.sock',
    process.env.MEXERICA_WHATSAPP_BRIDGE_ALLOW_NETWORK === 'true',
  )
  const bridge = new Bridge(token, connectWhatsApp, codec)
  serve(bridge, listen)
  say(`listening (${'unix' in listen ? 'unix socket' : 'tcp'})`)

  const shutdown = () => {
    void bridge.accounts.stopAll().finally(() => process.exit(0))
  }

  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)
}

if (import.meta.main) main()
