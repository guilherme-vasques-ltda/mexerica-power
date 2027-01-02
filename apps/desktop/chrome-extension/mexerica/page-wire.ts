const curve = { name: 'ECDSA', namedCurve: 'P-256' } as const
const signing = { name: 'ECDSA', hash: 'SHA-256' } as const
const MAX_WIRE = 48_000
const MAX_LIFE_MS = 8000
const codec = new TextEncoder()

type Scope = { installation: string; request: string; kind: 'command' | 'result' }
type Message = Scope & { sequence: number; expires: number; data: unknown }
type Signed = { payload: string; signature: string }

export const pageKeyPair = () => crypto.subtle.generateKey(curve, false, ['sign', 'verify'])

function encode(bytes: Uint8Array): string {
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
}

export async function signPageMessage(key: CryptoKey, message: Message): Promise<Signed> {
  const payload = JSON.stringify({ protocol: 'mexerica:skyberga:page:1', ...message })
  const bytes = codec.encode(payload)

  if (payload.length > MAX_WIRE || bytes.length > MAX_WIRE)
    throw new Error('Page message too large')
  const signature = await crypto.subtle.sign(signing, key, bytes)

  return { payload, signature: encode(new Uint8Array(signature)) }
}

function packet(input: unknown): Signed | undefined {
  if (!input || typeof input !== 'object') return
  const { payload, signature } = input as Partial<Signed>

  return typeof payload === 'string' &&
    payload.length <= MAX_WIRE &&
    typeof signature === 'string' &&
    /^[A-Za-z0-9+/]{86}==$/u.test(signature)
    ? { payload, signature }
    : undefined
}

export function pageVerifier(key: CryptoKey, expected: Scope, clock = Date.now) {
  const scope = { ...expected }
  let accepted = 0

  return async function verify(input: unknown): Promise<Message | undefined> {
    const wire = packet(input)

    if (!wire) return
    try {
      const bytes = codec.encode(wire.payload)
      const signature = Uint8Array.from(atob(wire.signature), (c) => c.charCodeAt(0))

      if (bytes.length > MAX_WIRE || !(await crypto.subtle.verify(signing, key, signature, bytes)))
        return
      const value = JSON.parse(wire.payload) as Partial<Message> & { protocol?: string }
      const { protocol, installation, request, kind, sequence, expires, data } = value
      const now = clock()

      if (
        protocol !== 'mexerica:skyberga:page:1' ||
        installation !== scope.installation ||
        request !== scope.request ||
        kind !== scope.kind ||
        typeof sequence !== 'number' ||
        !Number.isSafeInteger(sequence) ||
        sequence <= accepted ||
        typeof expires !== 'number' ||
        !Number.isSafeInteger(expires) ||
        expires <= now ||
        expires > now + MAX_LIFE_MS ||
        !Object.hasOwn(value, 'data')
      )
        return
      accepted = sequence

      return { installation, request, kind, sequence, expires, data }
    } catch {
      return
    }
  }
}
