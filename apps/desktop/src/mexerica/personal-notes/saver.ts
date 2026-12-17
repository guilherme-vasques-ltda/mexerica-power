import type { NoteFields } from './contract'

export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'failed' | 'conflict'
export type SaveResult =
  { kind: 'saved'; rev: number } | { kind: 'conflict' | 'failed' | 'gone' | 'refused' }

export const sameFields = (a: NoteFields, b: NoteFields) =>
  a.title === b.title && a.body === b.body && a.category === b.category

/**
 * Saves one note's draft, one request at a time. A reply only moves the saved base forward; it
 * never replaces what the person typed after the request left, and a newer draft is sent next
 * against the revision that reply returned.
 */
export function createSaver(
  initial: { rev: number; fields: NoteFields },
  send: (fields: NoteFields, baseRev: number) => Promise<SaveResult>,
  onChange: () => void,
  initialDraft?: NoteFields,
) {
  let base = initial
  let draft = initialDraft ?? initial.fields
  let status: SaveStatus = sameFields(draft, base.fields) ? 'saved' : 'dirty'
  let inFlight: Promise<SaveStatus> | null = null
  let closed = false
  let detached = false
  let notify = onChange
  const set = (next: SaveStatus) => {
    status = next
    if (!closed && !detached) notify()
  }

  async function run(): Promise<SaveStatus> {
    while (!sameFields(draft, base.fields)) {
      if (closed) return status
      const sent = draft

      set('saving')
      const result = await send(sent, base.rev)

      if (closed) return status
      if (result.kind !== 'saved') {
        set(result.kind === 'conflict' ? 'conflict' : 'failed')

        return status
      }
      base = { rev: result.rev, fields: sent }
    }
    set(sameFields(draft, base.fields) ? 'saved' : 'dirty')

    return status
  }

  return {
    get status() {
      return status
    },
    get base() {
      return base
    },
    get draft() {
      return draft
    },
    edit(next: NoteFields) {
      draft = next
      if (status !== 'saving' && status !== 'conflict')
        set(sameFields(draft, base.fields) ? 'saved' : 'dirty')
    },
    flush(): Promise<SaveStatus> {
      if (status === 'conflict') return Promise.resolve(status)
      inFlight ??= run().finally(() => {
        inFlight = null
      })

      return inFlight
    },
    /** After a conflict: build on the saved version, keeping or replacing the draft. */
    rebase(server: { rev: number; fields: NoteFields }, keepDraft: boolean) {
      base = server
      if (!keepDraft) draft = server.fields
      set(sameFields(draft, base.fields) ? 'saved' : 'dirty')
    },
    /** An editor shows this saver: it hears every change from now on. */
    attach(next: () => void) {
      notify = next
      detached = false
    },
    /** The editor closed: stop showing progress, but let a save already asked for finish. */
    detach() {
      detached = true
    },
    /** Stop for good: nothing more is sent. */
    close() {
      closed = true
    },
  }
}

const TITLE = 200

/**
 * A quick note: its first line is the title and the rest is the text. A first line longer than a
 * title is cut at a space and what does not fit opens the text, so nothing typed is lost.
 */
export function quickFields(text: string, category: string) {
  const [line = '', ...rest] = text.trim().split('\n')
  const first = line.trim()

  if (first.length <= TITLE) return { title: first, body: rest.join('\n').trim(), category }
  const space = first.lastIndexOf(' ', TITLE)
  const cut = space > 0 ? space : TITLE

  return {
    title: first.slice(0, cut).trim(),
    body: [first.slice(cut).trim(), ...rest].join('\n').trim(),
    category,
  }
}
