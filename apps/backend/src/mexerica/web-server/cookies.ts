// The server's cookies are all `__Host-`: this host only, over HTTPS, for every path.

export function readCookie(request: Request, name: string): string | undefined {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const [key, ...value] = part.split('=')

    // Every value the server writes is a 32 byte number; anything else is not one of ours.
    if (key?.trim() === name && /^[\w-]{43}$/u.test(value.join('='))) return value.join('=')
  }

  return undefined
}

export const cookie = (name: string, value: string, seconds: number, sameSite = 'Strict') =>
  `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=${sameSite}; Max-Age=${String(seconds)}`

export const clearCookie = (name: string) => cookie(name, '', 0)
