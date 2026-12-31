import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { useFollowFocus } from './useFollowFocus'
import { changeBlock, insertBlock, lineEnd, readDocument } from './visualDocument'
import { follow } from './visualFollow'

import type { Block, Change, Insert, VisualDocument } from './visualDocument'

export const LIMIT = 250_000
/** A field to focus once the next render is on screen. */
export type Focus = { id: number; field?: string; caret?: number }
export type VisualActions = ReturnType<typeof useVisualDocument>['actions']

type Input = { content: string; locked: boolean; onEdit: (content: string) => void }

export function useVisualDocument({ content, locked, onEdit }: Input) {
  const [state, setState] = useState(() => readDocument(content))
  const [editing, setEditing] = useState<number | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const current = useRef(state)
  const input = useRef({ locked, onEdit })
  const wanted = useRef<Focus | null>(null)
  const focused = useRef<number | null>(null)
  const pointer = useRef(false)
  const leaving = useRef<(() => void) | null>(null)

  // Before the effects that move the focus: the blur that follows reads these.
  useLayoutEffect(() => {
    current.current = state
    input.current = { locked, onEdit }
  })
  const { scope, hold } = useFollowFocus(root)

  // Text that arrives from elsewhere is shown at once.
  if (state.source !== content) {
    const next = readDocument(content, state)

    setState(next)
    hold(state.blocks, next.blocks)
    // An open text block goes where its text went, and closes rather than write over another.
    if (editing !== null) setEditing(follow(state.blocks, next.blocks, editing, 'text')?.id ?? null)
  }

  useLayoutEffect(() => {
    const target = wanted.current

    if (!target) return
    wanted.current = null
    const block = root.current?.querySelector(`[data-block="${String(target.id)}"]`)
    const selector = target.field ? `[data-field="${target.field}"]` : '[data-field]'
    const field = block
      ? (block.querySelector<HTMLElement>(selector) ??
        block.querySelector<HTMLElement>('[data-field]'))
      : root.current?.querySelector<HTMLElement>('[data-start]')

    field?.focus()
    if (target.caret !== undefined && field && 'setSelectionRange' in field)
      (field as HTMLTextAreaElement).setSelectionRange(target.caret, target.caret)
  })

  useEffect(() => {
    const down = () => {
      pointer.current = true
    }
    // The click under the pointer runs before the blocks move.
    const up = () => {
      pointer.current = false
      window.setTimeout(() => leaving.current?.())
    }

    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)

    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
    }
  }, [])

  const [actions] = useState(() => {
    function apply(next: VisualDocument) {
      const { source } = current.current

      if (next.source.length > LIMIT && next.source.length > source.length) {
        toast.error(t('A document can have at most 250,000 characters.'))

        return false
      }
      current.current = next
      setState(next)
      if (next.source !== source) input.current.onEdit(next.source)

      return true
    }

    function change(id: number, make: (block: Block) => Change | null, focus?: Focus) {
      const block = current.current.blocks.find((item) => item.id === id)
      const made = block && !input.current.locked ? make(block) : null

      if (!made) return
      const at = current.current.blocks.findIndex((item) => item.id === id)

      if (!apply(changeBlock(current.current, id, made))) return
      if (!focus) return
      const { blocks } = current.current
      // The block went away with its last item: its neighbour takes the focus.
      const kept = blocks.some((item) => item.id === id)

      wanted.current = kept ? focus : nearby(blocks, at)
    }

    // Text written as text gets its fields again.
    function settle() {
      const next = readDocument(current.current.source, current.current)

      current.current = next
      setState(next)

      return next
    }

    /** The neighbour of a block that is no longer there takes the focus. */
    const nearby = (blocks: Block[], at: number) => ({
      id: (blocks[at - 1] ?? blocks[at])?.id ?? -1,
    })

    function edit(id: number) {
      wanted.current = { id, field: 'text' }
      setEditing(id)
    }

    function close(id: number) {
      const at = current.current.blocks.findIndex((item) => item.id === id)
      const { blocks } = settle()

      wanted.current = blocks.some((item) => item.id === id)
        ? { id, field: 'edit' }
        : nearby(blocks, at)
      setEditing(null)
    }

    function leave(id: number) {
      const run = () => {
        leaving.current = null
        setEditing((open) => (open === id ? null : open))
        settle()
      }

      leaving.current = run
      if (!pointer.current) run()
    }

    function insert(kind: Insert) {
      if (input.current.locked) return
      leaving.current = null
      setEditing(null)
      settle()
      const { document, id } = insertBlock(current.current, kind, focused.current)

      if (!apply(document)) return
      focused.current = id
      wanted.current = { id }
      if (kind === 'text') setEditing(id)
    }

    return {
      change,
      edit,
      close,
      leave,
      insert,
      eol: () => lineEnd(current.current.source),
      focus: (id: number) => {
        focused.current = id
      },
    }
  })

  return { state, editing, root, scope, actions }
}
