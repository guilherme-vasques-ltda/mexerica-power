import { Pencil } from 'lucide-react'
import { useId } from 'react'

import { MessageResponse } from '../../components/agent/MessageResponse'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import type { VisualActions } from './useVisualDocument'
import type { Block } from './visualDocument'

type Props = {
  block: Block
  position: number
  locked: boolean
  teamId: string
  actions: VisualActions
}

/** The exact source of one block, for what has no fields of its own. */
export function VisualSource({ block, position, locked, actions }: Omit<Props, 'teamId'>) {
  return (
    <textarea
      data-field="text"
      dir="auto"
      rows={1}
      className="w-full resize-none rounded-md border border-line-control bg-transparent px-3 py-2 font-mono text-sm leading-6 outline-none [field-sizing:content] focus:border-line-focus"
      aria-label={t('Text of block {n}', { n: position })}
      readOnly={locked}
      value={block.text}
      onChange={(event) => {
        const value = event.target.value.replaceAll(/\r\n|\r|\n/g, actions.eol())

        actions.change(block.id, () => ({ text: value }))
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.stopPropagation()
          actions.close(block.id)
        }
      }}
    />
  )
}

export function EditTextButton({
  id,
  locked,
  actions,
  describedBy,
}: Pick<Props, 'locked' | 'actions'> & { id: number; describedBy?: string }) {
  return (
    <IconButton
      size="sm"
      label={t('Edit text')}
      icon={<Pencil />}
      data-field="edit"
      aria-describedby={describedBy}
      disabled={locked}
      onClick={() => actions.edit(id)}
    />
  )
}

// Link and footnote definitions, with their following lines, show nothing when rendered.
const DEFINITION = /^ {0,3}\[[^\]\n]+\]:/
const onlyDefinitions = (text: string) =>
  DEFINITION.test(text) &&
  text.split(/\r?\n/).every((line) => DEFINITION.test(line) || /^(?:[ \t]| {0,3}["'(])/.test(line))

/** A block shown as the preview shows it. */
export function VisualText({ block, source, locked, teamId, actions }: Props & { source: string }) {
  const id = useId()
  const note = block.kind === 'other' && block.note

  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1 space-y-1">
        {note && (
          <p className="text-xs text-secondary">
            {note === 'table'
              ? t('This table can only be edited as text.')
              : t('This list can only be edited as text.')}
          </p>
        )}
        <div id={id} className="selectable min-w-0 overflow-x-auto">
          {onlyDefinitions(block.text) ? (
            <pre className="whitespace-pre-wrap font-mono text-sm leading-6 text-secondary">
              {block.text}
            </pre>
          ) : (
            <MessageResponse disableRawHtml teamId={teamId}>
              {source}
            </MessageResponse>
          )}
        </div>
      </div>
      <EditTextButton id={block.id} locked={locked} actions={actions} describedBy={id} />
    </div>
  )
}
