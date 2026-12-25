import type { NoteFields } from './contract'

export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'failed' | 'conflict'
export type SaveResult =
  { kind: 'saved'; rev: number } | { kind: 'conflict' | 'failed' | 'blocked' | 'gone' | 'refused' }

export const sameFields = (a: NoteFields, b: NoteFields) =>
  a.title === b.title &&
  a.body === b.body &&
  a.category === b.category &&
  a.color === b.color &&
  a.pinned === b.pinned &&
  a.archived === b.archived

/** Starts with the time, which the server checks: it accepts a request for 24 hours. */
export const newOpId = () => `${String(Date.now())}-${crypto.randomUUID()}`

/**
 * Saves one note's draft, one request at a time. A reply only moves the saved base forward; it
 * never replaces what the person typed after the request left, and a newer draft is sent next
 * against the revision that reply returned. A save whose answer was lost may have landed, so the
 * same request goes first again: the server answers it once, and only a real change elsewhere is
 * a conflict.
 */
export function createSaver(
  initial: { rev: number; fields: NoteFields },
  send: (fields: NoteFields, baseRev: number, opId: string) => Promise<SaveResult>,
  onChange: () => void,
  initialDraft?: NoteFields,
) {
  let base = initial
  let draft = initialDraft ?? initial.fields
  let status: SaveStatus = sameFields(draft, base.fields) ? 'saved' : 'dirty'
  let inFlight: Promise<SaveStatus> | null = null
  /** The request sent with no answer. A save `blocked` here never left, so it is not one. */
  let unanswered: { fields: NoteFields; opId: string } | null = null
  /** The server may hold a text other than `base`, even once the request is too old to repeat. */
  let unsure = false
  let closed = false
  let detached = false
  let notify = onChange
  const set = (next: SaveStatus) => {
    status = next
    if (!closed && !detached) notify()
  }

  const clean = () => !unsure && sameFields(draft, base.fields)

  async function run(): Promise<SaveStatus> {
    while (!clean()) {
      if (closed) return status
      const sent = unanswered ?? { fields: draft, opId: newOpId() }

      set('saving')
      const result = await send(sent.fields, base.rev, sent.opId)

      if (closed) return status
      if (result.kind === 'failed') {
        unanswered = sent
        unsure = true
      } else if (result.kind !== 'blocked') unanswered = null
      if (result.kind !== 'saved') {
        set(result.kind === 'conflict' ? 'conflict' : 'failed')

        return status
      }
      base = { rev: result.rev, fields: sent.fields }
      unsure = false
    }
    set('saved')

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
      if (status !== 'saving' && status !== 'conflict') set(clean() ? 'saved' : 'dirty')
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
      unanswered = null
      unsure = false
      if (!keepDraft) draft = server.fields
      set(clean() ? 'saved' : 'dirty')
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
