import { ListTodo, X } from 'lucide-react'
import { memo, useId } from 'react'

import { Checkbox } from '../../components/ui/checkbox'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { pasteItems, splitItem } from './visualListEdits'
import { checkItem, columns, itemValue, toggleTask, withValue, writeItem } from './visualListSource'
import { EditTextButton } from './VisualText'

import type { VisualActions } from './useVisualDocument'
import type { Block } from './visualDocument'
import type { Item } from './visualListSource'
import type { ClipboardEvent, KeyboardEvent } from 'react'

type Props = {
  /** The block's id: the rest of it changes with every keystroke in any item. */
  id: number
  item: Item
  index: number
  level: number
  safe: boolean
  locked: boolean
  actions: VisualActions
}

const listOf = (block: Block) => (block.kind === 'list' ? block.items : null)

function rowActions({ id, index, actions }: Pick<Props, 'id' | 'index' | 'actions'>) {
  const update = (make: (item: Item) => Item, field?: string) =>
    actions.change(
      id,
      (current) => {
        const items = listOf(current)

        return items && { items: items.map((item, at) => (at === index ? make(item) : item)) }
      },
      field ? { id, field } : undefined,
    )
  const remove = () => {
    const previous = Math.max(0, index - 1)
    const focus = { id, field: `i${String(previous)}`, caret: 0 }

    actions.change(
      id,
      (current) => {
        const items = listOf(current)

        if (items && index) focus.caret = itemValue(items[previous]).length

        return items && { remove: index }
      },
      focus,
    )
  }

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) return
    const { value, selectionStart, selectionEnd } = event.currentTarget

    if (event.key === 'Backspace' && !value) {
      event.preventDefault()
      remove()
    } else if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      const focus = { id, field: '', caret: 0 }

      actions.change(
        id,
        (current) => {
          const items = listOf(current)

          if (!items) return null
          const caret = selectionStart ?? value.length
          // A selection is replaced by the new line.
          const cut = withValue(
            items[index],
            value.slice(0, caret) + value.slice(selectionEnd ?? caret),
            actions.eol(),
          )
          const split = splitItem(items.with(index, cut), index, caret, actions.eol())

          focus.field = `i${String(split.focus)}`

          return { items: split.items }
        },
        focus,
      )
    }
  }

  function paste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const text = event.clipboardData.getData('text/plain')
    const { selectionStart, selectionEnd, value } = event.currentTarget
    const focus = { id, field: '', caret: 0 }
    let handled = false

    actions.change(
      id,
      (current) => {
        const items = listOf(current)
        const range: [number, number] = [selectionStart, selectionEnd ?? value.length]
        const pasted = items && pasteItems(items, index, range, text, actions.eol())

        if (!pasted) return null
        handled = true
        focus.field = `i${String(pasted.focus)}`
        focus.caret = pasted.caret

        return { items: pasted.items }
      },
      focus,
    )
    if (handled) event.preventDefault()
  }

  return { update, remove, keyDown, paste }
}

export const VisualListItem = memo(function VisualListItem(props: Props) {
  const { id, item, index, level, safe, locked, actions } = props
  const { update, remove, keyDown, paste } = rowActions(props)
  const number = index + 1
  const name =
    level > 1 ? t('Item {n}, level {level}', { n: number, level }) : t('Item {n}', { n: number })
  const ordered = /^\d/.test(item.marker)
  const labelId = useId()
  const checkName = item.content.trim() || t('Checkbox of item {n}', { n: number })

  return (
    <li
      className="group flex items-start gap-2 [contain-intrinsic-size:auto_2.25rem] [content-visibility:auto]"
      style={{ marginInlineStart: `${String(columns(item.indent) * 0.625)}rem` }}
    >
      <span aria-hidden className="min-w-4 py-1 text-end text-sm leading-6 text-tertiary">
        {ordered ? item.marker : !item.box && '•'}
      </span>
      {item.box && (
        <>
          {/* Without a label to point at, the checkbox searches the whole page for one, which
              takes seconds in a long list. */}
          <span id={labelId} className="sr-only">
            {checkName}
          </span>
          <Checkbox
            className="mt-2"
            checked={item.box !== '[ ]'}
            disabled={locked || !safe}
            aria-label={checkName}
            aria-labelledby={labelId}
            onCheckedChange={(checked) => update((target) => checkItem(target, checked))}
          />
        </>
      )}
      {safe ? (
        <textarea
          data-field={`i${String(index)}`}
          dir="auto"
          rows={1}
          className="min-w-0 flex-1 resize-none rounded-md border border-transparent bg-transparent px-2 py-1 text-sm leading-6 outline-none [field-sizing:content] hover:border-line-control focus:border-line-focus"
          aria-label={name}
          readOnly={locked}
          value={itemValue(item)}
          onChange={(event) => {
            const { value } = event.target

            update((target) => withValue(target, value, actions.eol()))
          }}
          onKeyDown={keyDown}
          onPaste={paste}
        />
      ) : (
        <div className="min-w-0 flex-1">
          <pre className="selectable overflow-x-auto rounded-md bg-surface-muted px-2 py-1 font-mono text-sm leading-6">
            {writeItem(item)}
          </pre>
          <div className="flex items-center justify-between gap-2 text-xs text-secondary">
            {t('This item can only be edited as text.')}
            <EditTextButton id={id} locked={locked} actions={actions} />
          </div>
        </div>
      )}
      <div className="flex py-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 motion-reduce:transition-none">
        <IconButton
          size="sm"
          label={
            item.box
              ? t('Remove checkbox from item {n}', { n: number })
              : t('Add a checkbox to item {n}', { n: number })
          }
          disabled={locked || !safe}
          icon={<ListTodo />}
          onClick={() => update(toggleTask, `i${String(index)}`)}
        />
        <IconButton
          size="sm"
          label={t('Remove item {n}', { n: number })}
          disabled={locked}
          icon={<X />}
          onClick={remove}
        />
      </div>
    </li>
  )
})
