// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Bold, Bot, Code, Italic, List } from 'lucide-react'
import { useRef, useState } from 'react'

import { MessageResponse } from '../../components/agent/MessageResponse'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { CorrectionCheck } from '../research/CorrectionCheck'

import { DocumentMove } from './DocumentMove'
import { EditorActions } from './EditorActions'
import { Conflict } from './EditorHistory'
import { useEditor } from './EditorSession'
import { EditorTitle } from './EditorTitle'
import { EditorSourceWatch } from './source-watch/EditorSourceWatch'
import { useDriveMove } from './useDriveEnabled'
import { useFocusAfterConflict } from './useFocusAfterConflict'
import { VisualEditor, VisualInserts } from './VisualEditor'

import type { EditorProps } from './contract'
import type { VisualHandle } from './VisualEditor'

export function Editor(props: EditorProps) {
  const user = useCurrentUser()
  const key = JSON.stringify(['drive', user?.id, props.teamId, props.doc.id, props.wiki])

  return <DocumentEditor key={key} {...props} storageKey={user && !props.wiki ? key : undefined} />
}

function Ask({
  selection,
  choices,
  onAsk,
}: Pick<EditorProps, 'choices' | 'onAsk'> & { selection: string }) {
  if (!choices.bots.length) return null
  const quoted = selection
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n')

  return (
    <Menu>
      <MenuTrigger
        disabled={!selection}
        title={selection ? selection.slice(0, 120) : t('Select text to ask a Bot')}
        className="ml-auto flex items-center gap-1 rounded-md px-2 py-1 text-xs text-secondary enabled:hover:bg-state-hover disabled:opacity-50"
      >
        <Bot className="size-4" />
        {t('Ask about selection')}
      </MenuTrigger>
      <MenuContent align="end">
        {choices.bots.map((bot) => (
          <MenuItem
            key={bot.id}
            onClick={() => onAsk(bot.id, `${t('Can you explain this excerpt?')}\n\n${quoted}`)}
          >
            {bot.name}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  )
}

function DocumentEditor(props: EditorProps & { storageKey?: string }) {
  const session = useEditor(props, props.storageKey)
  const moves = useDriveMove() && !props.wiki
  const { editable, draft, edit, locked, conflict, dirty, pending, head } = session
  const { id, ownerId, scope, sequence, version, publishedVersion, grants } = head
  const [chosen, setMode] = useState<'markdown' | 'visual' | 'preview'>(
    editable ? 'markdown' : 'preview',
  )
  // A document that stops being editable has no fields to show.
  const mode = chosen === 'visual' && !editable ? 'preview' : chosen
  const preview = mode !== 'markdown'
  const visual = useRef<VisualHandle>(null)
  const [selection, setSelection] = useState('')
  const editor = useRef<HTMLTextAreaElement>(null)
  const reading = useRef<HTMLDivElement>(null)

  useFocusAfterConflict(conflict, editor, reading)
  const excerpt = draft.content.includes(selection) || preview ? selection : ''
  const statement = excerpt.trim()
  const start = head.content.indexOf(statement)
  const checkable =
    Boolean(statement) &&
    !/[\r\n]/u.test(statement) &&
    statement.length <= 1_000 &&
    start >= 0 &&
    !head.content.includes(statement, start + 1)

  const review =
    editable &&
    !dirty &&
    !pending &&
    !conflict &&
    scope === 'personal' &&
    head.canManage &&
    sequence !== undefined &&
    publishedVersion === undefined &&
    grants.length === 0

  function selectPreview(event: { target: EventTarget }) {
    // A field keeps its own selection, read when it changes.
    if ((event.target as Element).matches?.('textarea, input')) return
    const range = window.getSelection()

    setSelection(
      range &&
        reading.current?.contains(range.anchorNode) &&
        reading.current.contains(range.focusNode)
        ? range.toString()
        : '',
    )
  }

  function format(marker: string) {
    const area = editor.current

    if (!area || locked) return
    const { selectionStart: start, selectionEnd: end, value } = area
    const selected = value.slice(start, end)
    const formatted =
      marker === '- '
        ? selected
            .split('\n')
            .map((line) => marker + line)
            .join('\n')
        : marker + selected + marker
    const content = value.slice(0, start) + formatted + value.slice(end)

    if (content.length > 250000) return
    edit({ content })
    area.focus()
    requestAnimationFrame(() => area.setSelectionRange(start + marker.length, end + marker.length))
  }

  return (
    <section
      className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-y-auto text-main"
      onKeyDown={(event) => {
        if (!(event.metaKey || event.ctrlKey) || event.nativeEvent.isComposing) return
        const key = event.key.toLowerCase()

        if (key === 's') {
          event.preventDefault()
          session.save()
        } else if (
          editable &&
          editor.current?.isSameNode(event.target as Node) &&
          (key === 'b' || key === 'i')
        ) {
          event.preventDefault()
          format(key === 'b' ? '**' : '_')
        }
      }}
    >
      <EditorActions {...props} session={session} selection={excerpt} moves={moves} />
      <DocumentMove session={session} canMove={moves} />
      {conflict && <Conflict session={session} />}
      <EditorTitle session={session} wiki={props.wiki} />
      <div className="flex flex-wrap items-center gap-1 border-b border-line-control px-5 py-2">
        {(
          [
            ['markdown', t('Markdown')],
            ...(editable ? [['visual', t('Visual')] as const] : []),
            ['preview', t('Preview')],
          ] as const
        ).map(([value, label]) => (
          <Button
            key={value}
            size="xs"
            variant={mode === value ? 'secondary' : 'ghost'}
            aria-pressed={mode === value}
            onClick={() => {
              setSelection('')
              setMode(value)
            }}
          >
            {label}
          </Button>
        ))}
        {mode === 'visual' && (
          <VisualInserts locked={locked} onInsert={(kind) => visual.current?.insert(kind)} />
        )}
        {editable && !preview && (
          <>
            <IconButton
              size="sm"
              label={t('Bold')}
              disabled={locked}
              icon={<Bold />}
              onClick={() => format('**')}
            />
            <IconButton
              size="sm"
              label={t('Italic')}
              disabled={locked}
              icon={<Italic />}
              onClick={() => format('_')}
            />
            <IconButton
              size="sm"
              label={t('Inline code')}
              disabled={locked}
              icon={<Code />}
              onClick={() => format('`')}
            />
            <IconButton
              size="sm"
              label={t('Bullet list')}
              disabled={locked}
              icon={<List />}
              onClick={() => format('- ')}
            />
          </>
        )}
        {review && (
          <CorrectionCheck
            key={sequence}
            userId={ownerId}
            teamId={props.teamId}
            document={{ id, sequence, version }}
            agents={props.choices.bots}
            selection={checkable ? statement : ''}
          />
        )}
        <EditorSourceWatch
          session={session}
          teamId={props.teamId}
          wiki={props.wiki}
          agents={props.choices.bots}
          area={() => editor.current}
          showText={() => setMode('markdown')}
        />
        <Ask choices={props.choices} selection={excerpt} onAsk={props.onAsk} />
      </div>
      {mode === 'visual' ? (
        <div
          ref={reading}
          tabIndex={-1}
          onMouseUp={selectPreview}
          onKeyUp={selectPreview}
          onSelect={({ target }) => {
            const area = target as HTMLTextAreaElement

            if (typeof area.value === 'string')
              setSelection(area.value.slice(area.selectionStart ?? 0, area.selectionEnd ?? 0))
          }}
          className="min-h-32 min-w-0 flex-1 overflow-y-auto px-7 py-5"
        >
          <VisualEditor
            ref={visual}
            content={draft.content}
            locked={locked}
            teamId={props.teamId}
            onEdit={(content) => edit({ content })}
          />
        </div>
      ) : preview ? (
        <div
          ref={reading}
          tabIndex={-1}
          onMouseUp={selectPreview}
          onKeyUp={selectPreview}
          className="selectable min-h-32 flex-1 overflow-auto px-7 py-5"
        >
          <MessageResponse disableRawHtml teamId={props.teamId}>
            {draft.content}
          </MessageResponse>
        </div>
      ) : (
        <textarea
          className="min-h-32 w-full flex-1 resize-none border border-transparent bg-transparent px-7 py-5 font-mono text-sm leading-6 outline-none focus:border-line-focus"
          aria-label={t('Markdown')}
          ref={editor}
          readOnly={!editable || locked}
          maxLength={250000}
          value={draft.content}
          placeholder={t('Write in Markdown…')}
          onChange={(event) => edit({ content: event.target.value })}
          onSelect={({ currentTarget: area }) =>
            setSelection(area.value.slice(area.selectionStart, area.selectionEnd))
          }
        />
      )}
      <footer className="flex justify-between gap-2 border-t border-line-control px-5 py-2 text-xs text-tertiary">
        <span>{editable && session.head.scope === 'personal' && t('Autosave')}</span>
        <span>{draft.content.length} / 250000</span>
      </footer>
    </section>
  )
}
