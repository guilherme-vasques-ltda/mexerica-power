// The only way the E-mail plugin reaches a mail server: a public host, a fixed port, checked TLS.
import net from 'node:net'

import { OutboundBlockedError, resolvePublicTarget } from '@/lib/net/safe-outbound'

import { mailErrors } from './errors'

import type { MailEndpoint } from './contract'

export const NETWORK_TIMEOUT_MS = 30_000

export type MailTarget = {
  /** The address that was checked. The connection goes to it, so a second lookup cannot swap it. */
  address: string
  port: number
  /** `true`: TLS from the first byte. `false`: STARTTLS, which is then required. */
  secure: boolean
  tls: { servername: string; ca?: string }
}
export type MailDial = (endpoint: MailEndpoint) => Promise<MailTarget>

/** Resolved and classified again before every connection. Nothing is cached. */
export const dialPublic: MailDial = async (endpoint) => {
  const rehearsal = process.env.MEXERICA_E2E_MAIL

  if (rehearsal) {
    const fake = JSON.parse(rehearsal) as { imap: number; smtp: number; ca: string }

    return {
      address: '127.0.0.1',
      port: endpoint.port === 993 ? fake.imap : fake.smtp,
      secure: true,
      tls: { servername: endpoint.host, ca: fake.ca },
    }
  }
  try {
    const target = await resolvePublicTarget(`https://${endpoint.host}/`)

    return {
      address: target.address,
      port: endpoint.port,
      secure: endpoint.security === 'tls',
      tls: { servername: endpoint.host },
    }
  } catch (error) {
    if (error instanceof OutboundBlockedError && error.status === 502)
      throw mailErrors.unreachable()
    throw mailErrors.host()
  }
}

/** A socket to the checked address. It is closed when `signal` aborts, at whatever step it is. */
export function openSocket(target: MailTarget, signal: AbortSignal): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(mailErrors.unreachable())

      return
    }
    const socket = net.connect({ host: target.address, port: target.port })
    const stop = () => {
      socket.destroy()
      reject(mailErrors.unreachable())
    }
    const timer = setTimeout(stop, NETWORK_TIMEOUT_MS)

    signal.addEventListener('abort', stop, { once: true })
    socket.once('close', () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      reject(mailErrors.unreachable())
    })
    socket.once('error', stop)
    socket.once('connect', () => {
      clearTimeout(timer)
      socket.off('error', stop)
      resolve(socket)
    })
  })
}
