import { createHmac } from 'node:crypto'

import { must } from './binding-access-scenarios.ts'

import type { Client } from './binding-access-scenarios.ts'

/** An authenticator app: each code is for a newer 30-second step, as the backend requires. */
export class Authenticator {
  private last = 0

  private readonly secret: string

  constructor(secret: string) {
    this.secret = secret
  }

  async code(): Promise<string> {
    const now = () => Math.floor(Date.now() / 30_000)

    // One step of drift is allowed, so a code for the next step can go out before it starts.
    while (this.last + 1 > now() + 1) await new Promise((done) => setTimeout(done, 1000))
    this.last = Math.max(this.last + 1, now())

    return totp(this.secret, this.last)
  }
}

function totp(secret: string, step: number): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const bits = [...secret.replaceAll('=', '').toUpperCase()]
    .map((c) => alphabet.indexOf(c).toString(2).padStart(5, '0'))
    .join('')
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)))
  const counter = Buffer.alloc(8)

  counter.writeBigUInt64BE(BigInt(step))
  const mac = createHmac('sha1', key).update(counter).digest()
  const offset = mac[mac.length - 1]! & 0xf

  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

export async function turnOnMfa(as: Client): Promise<Authenticator> {
  const setup = await as('POST', '/auth/mfa/totp/setup')

  must(
    setup.status === 200,
    `two-factor setup to start, got ${String(setup.status)}: ${setup.text}`,
  )
  const authenticator = new Authenticator((setup.body as { secret: string }).secret)
  const confirmed = await as('POST', '/auth/mfa/totp/confirm', { code: await authenticator.code() })

  must(confirmed.status === 200, `two-factor authentication on, got ${confirmed.text}`)

  return authenticator
}

export async function turnOffMfa(as: Client, authenticator: Authenticator): Promise<void> {
  const enabled = async () => {
    const reply = await as('GET', '/auth/mfa')

    must(reply.status === 200, `two-factor status, got ${String(reply.status)}`)

    return (reply.body as { enabled: boolean }).enabled
  }

  if (await enabled()) {
    const off = await as('POST', '/auth/mfa/disable', { code: await authenticator.code() })

    must(off.status === 204, `two-factor authentication off, got ${String(off.status)}`)
  }
  must((await enabled()) === false, 'two-factor authentication to be off for the next scenario')
}
