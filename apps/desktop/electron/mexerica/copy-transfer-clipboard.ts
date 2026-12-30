import { createHash } from 'node:crypto'

export type ClipboardState = 'same' | 'changed' | 'unknown'

type ClipboardReader = {
  read: () => Promise<{ types: string[]; getType: (type: string) => Promise<unknown> }[]>
}

const READ_TIMEOUT_MS = 5_000
// macOS lists the search field's text among the types, though it is not a copy.
const FIND_TEXT = 'electron application/findtext'

async function openClipboard(clipboard: ClipboardReader) {
  const [item] = await clipboard.read()
  const types = item?.types.filter((type) => type !== FIND_TEXT) ?? []

  // Only a digest is kept, never what the person copied. A picture is encoded in full
  // on every read, so it is read only when no text or file list identifies the copy.
  const digest = async (): Promise<string | null> => {
    const hash = createHash('sha256')
    const add = async (type: string) => {
      if (!item || !types.includes(type)) return 0
      const payload = await item.getType(type)

      if (!(payload instanceof Blob)) return 0
      hash.update(`${type}:${payload.size}:`).update(new Uint8Array(await payload.arrayBuffer()))

      return payload.size
    }
    const copied = (await add('text/uri-list')) + (await add('text/plain'))
    const formatted = await add('text/html')
    const picture = copied ? 0 : await add('image/png')

    return copied + formatted + picture ? hash.digest('hex') : null
  }

  return { types: types.join('\n'), digest }
}

async function readWithin<T>(work: () => Promise<T>, timeoutMs: number): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs)
  })

  try {
    return await Promise.race([work(), timeout])
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** Remembers what is on the clipboard now; the result tells whether it is still there. */
export function holdClipboard(
  clipboard: ClipboardReader,
  timeoutMs = READ_TIMEOUT_MS,
): () => Promise<ClipboardState> {
  const held = readWithin(async () => {
    const { types, digest } = await openClipboard(clipboard)

    return { types, digest: await digest() }
  }, timeoutMs)

  return async () => {
    const before = await held

    if (!before) return 'unknown'
    const state = await readWithin(async (): Promise<ClipboardState> => {
      const { types, digest } = await openClipboard(clipboard)

      if (types !== before.types) return 'changed'
      if (!types) return 'same'

      // Content in another program's own format has no digest: its list of types stands for it.
      return (await digest()) === before.digest ? 'same' : 'changed'
    }, timeoutMs)

    return state ?? 'unknown'
  }
}

/** Where the system counts clipboard changes, nothing has to be read. */
export function holdClipboardCount(count: () => number): () => Promise<ClipboardState> {
  const held = count()

  return async () => (count() === held ? 'same' : 'changed')
}
