import {
  ICON_FILE_MAX_BYTES,
  ICON_FILE_TYPES,
  iconLinkAllowed,
} from '../../src/mexerica/mcp-icons.ts'

async function readCapped(res: Response): Promise<Buffer> {
  const parts: Uint8Array[] = []
  let size = 0

  if (!res.body) throw new Error('icon_link_empty')
  for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += part.byteLength
    if (size > ICON_FILE_MAX_BYTES) throw new Error('icon_link_too_large')
    parts.push(part)
  }

  return Buffer.concat(parts)
}

/** Reads the image behind an https link: no cookies, 10 seconds, PNG, JPG or SVG, 512 KB at most. */
export async function fetchIconLink(raw: string, get: typeof fetch = fetch): Promise<string> {
  if (!iconLinkAllowed(raw)) throw new Error('icon_link_invalid')
  const res = await get(raw.trim(), {
    redirect: 'follow',
    credentials: 'omit',
    signal: AbortSignal.timeout(10_000),
    headers: { accept: ICON_FILE_TYPES.join(', ') },
  })

  if (!res.ok || (res.url && !res.url.startsWith('https://'))) {
    throw new Error('icon_link_unreachable')
  }
  const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()

  if (!ICON_FILE_TYPES.includes(type)) throw new Error('icon_link_not_image')

  return `data:${type};base64,${(await readCapped(res)).toString('base64')}`
}
