export type UnsavedEditor = {
  id?: string
  tabId?: string
  paneId: string
  dirty: () => boolean
  pending: () => Promise<boolean> | null
  save: () => Promise<boolean>
  discard: () => void
}

type Review = {
  busy: boolean
  editors: UnsavedEditor[]
  finish: (discard?: () => void) => void
  cancel: () => void
}

/** Each renderer has its own registry. Pane IDs scope workspace navigation within it. */
export function createUnsavedChanges() {
  const editors = new Set<UnsavedEditor>()
  const listeners = new Set<() => void>()
  let review: Review | null = null

  function notify() {
    for (const listener of listeners) listener()
  }

  function publish(next: Review | null) {
    review = next
    notify()
  }

  function release(selected: UnsavedEditor[]) {
    for (const editor of selected) editors.delete(editor)
    notify()
  }

  const affected = (matches: (editor: UnsavedEditor) => boolean) =>
    [...editors].filter(
      (editor) => matches(editor) && (editor.dirty() || editor.pending() !== null),
    )

  function ask(
    matches: (editor: UnsavedEditor) => boolean,
    proceed: Review['finish'],
    cancel: () => void,
  ) {
    const selected = affected(matches)

    if (!selected.length) {
      proceed()

      return
    }
    if (review) {
      cancel()

      return
    }
    const pending = selected.flatMap((editor) => {
      const task = editor.pending()

      return task ? [{ editor, task }] : []
    })
    const finish: Review['finish'] = (discard) => {
      publish(null)
      proceed(discard)
    }
    const next = { busy: pending.length > 0, editors: selected, finish, cancel }

    publish(next)
    if (pending.length)
      void Promise.allSettled(pending.map(({ task }) => task)).then((results) => {
        if (review !== next) return
        const saved = pending
          .filter((_, i) => results[i]?.status === 'fulfilled' && results[i].value)
          .map(({ editor }) => editor)

        release(saved)
        const remaining = affected(matches)

        if (remaining.length) publish({ ...next, editors: remaining, busy: false })
        else finish()
      })
  }

  return {
    register(editor: UnsavedEditor) {
      editors.add(editor)
      notify()

      return () => {
        release([editor])
      }
    },
    hasChanges: () => affected(() => true).length > 0,
    subscribe(this: void, listener: () => void) {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
    snapshot: () => review,
    leave(proceed: () => void, matches: (editor: UnsavedEditor) => boolean = () => true) {
      ask(
        matches,
        (discard) => {
          discard?.()
          proceed()
        },
        () => {},
      )
    },
    /** Closing several windows commits discards only once every window agrees. */
    prepare() {
      return new Promise<false | ((confirmed: boolean) => void)>((resolve) => {
        ask(
          () => true,
          (discard) => {
            // A different window may still veto the operation. Keep this one blocked until it answers.
            publish({ busy: true, editors: [], finish: () => {}, cancel: () => {} })
            resolve((confirmed) => {
              if (confirmed) discard?.()
              publish(null)
            })
          },
          () => resolve(false),
        )
      })
    },
    decide(action: 'keep' | 'discard' | 'save') {
      const current = review

      if (!current || current.busy) return
      if (action === 'keep') {
        publish(null)
        current.cancel()
      } else if (action === 'discard') {
        current.finish(() => {
          release(current.editors)
          for (const editor of current.editors) editor.discard()
        })
      } else {
        const saving = { ...current, busy: true }

        publish(saving)
        void Promise.allSettled(current.editors.map((editor) => editor.save())).then((results) => {
          if (review !== saving) return
          const saved = current.editors.filter((_, i) => {
            const result = results[i]

            return result?.status === 'fulfilled' && result.value
          })

          release(saved)
          if (saved.length === current.editors.length) current.finish()
          else {
            publish(null)
            current.cancel()
          }
        })
      }
    },
  }
}

export const unsavedChanges = createUnsavedChanges()
