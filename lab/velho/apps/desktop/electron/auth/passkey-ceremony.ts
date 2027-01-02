/** Codes the screens turn into a sentence in the app's language (src/lib/passkeyFailure.ts). */
export const PASSKEY_ERROR = {
  cancelled: 'passkey_cancelled',
  timeout: 'passkey_timeout',
  unreadable: 'passkey_unreadable',
  unavailable: 'passkey_unavailable',
} as const

export function passkeyError(code: (typeof PASSKEY_ERROR)[keyof typeof PASSKEY_ERROR]): Error {
  return new Error(code)
}

/** The page the system browser opens: the ceremony's options ride in the fragment, never sent to a server. */
export function passkeyPageUrl(
  webBaseUrl: string,
  input: { mode: 'get' | 'create'; options: unknown; port: number; state: string },
): string {
  const page = new URL('/passkey', webBaseUrl)

  page.hash = new URLSearchParams({
    mode: input.mode,
    options: Buffer.from(JSON.stringify(input.options)).toString('base64url'),
    redirect: `http://127.0.0.1:${String(input.port)}/callback`,
    state: input.state,
  }).toString()

  return page.toString()
}

/** The browser's answer from the loopback callback; a missing or garbled one is a refusal the person can read. */
export function readPasskeyAnswer(credential: string | null): unknown {
  if (!credential) throw passkeyError(PASSKEY_ERROR.cancelled)
  try {
    return JSON.parse(Buffer.from(credential, 'base64url').toString('utf8'))
  } catch {
    throw passkeyError(PASSKEY_ERROR.unreadable)
  }
}
