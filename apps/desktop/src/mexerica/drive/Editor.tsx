// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Bold, Bot, Code, Folder, Italic, List } from 'lucide-react'
import { useRef, useState } from 'react'

import { MessageResponse } from '../../components/agent/MessageResponse'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { CorrectionCheck } from '../research/CorrectionCheck'

import { DocumentMove } from './DocumentMove'
import { EditorActions } from './EditorActions'
import { Conflict } from './EditorHistory'
import { useEditor } from './EditorSession'
import { useDriveMove } from './useDriveEnabled'
import { revealWatchExcerpt } from './source-watch/position'
import { SourceWatchAction } from './source-watch/SourceWatch'

import type { EditorProps } from './contract'
import type { Session } from './EditorSession'

export function Editor(props: EditorProps) {
  const user = useCurrentUser()
  const key = JSON.stringify(['drive', user?.id, props.teamId, props.doc.id, props.wiki])

  return <DocumentEditor key={key} {...props} storageKey={user && !props.wiki ? key : undefined} />
}

function Title({ session, wiki }: { session: Session; wiki: boolean }) {
  const { draft, edit, editable, locked } = session

  return (
    <div className="space-y-1 px-5 pt-4 pb-2">
      {editable ? (
        <>
          <InputGroup className="flex items-center rounded-md px-2 py-1">
            <InputGroupInput
              className="text-xl font-semibold text-main"
              value={draft.title}
              readOnly={locked}
              aria-label={t('Document title')}
              placeholder={t('Document title')}
              maxLength={160}
              onChange={(event) => edit({ title: event.target.value })}
            />
          </InputGroup>
          <InputGroup className="flex items-center gap-2 rounded-md px-2 py-1 text-xs text-secondary">
            <Folder className="size-3.5" />
            <InputGroupInput
              aria-label={t('Folder')}
              placeholder={t('Folder (optional)')}
              value={draft.folder}
              readOnly={locked}
              maxLength={256}
              onChange={(event) => edit({ folder: event.target.value })}
            />
          </InputGroup>
        </>
      ) : (
        <h1 className="selectable px-2 text-xl font-semibold break-words text-main">
          {draft.title}
        </h1>
      )}
      {!wiki && draft.template && <p className="px-2 text-xs text-secondary">{t('Template')}</p>}
    </div>
  )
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
  const [preview, setPreview] = useState(!editable)
  const [selection, setSelection] = useState('')
  const editor = useRef<HTMLTextAreaElement>(null)
  const reading = useRef<HTMLDivElement>(null)
  const excerpt = draft.content.includes(selection) || preview ? selection : ''
  const statement = excerpt.trim()
  const start = head.content.indexOf(statement)
  const checkable =
    Boolean(statement) &&
    !/[\r\n]/u.test(statement) &&
    statement.length <= 1_000 &&
    start >= 0 &&
    head.content.indexOf(statement, start + 1) < 0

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

  function selectPreview() {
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
      <Title session={session} wiki={props.wiki} />
      <div className="flex flex-wrap items-center gap-1 border-b border-line-control px-5 py-2">
        {[t('Markdown'), t('Preview')].map((label, index) => (
          <Button
            key={label}
            size="xs"
            variant={preview === Boolean(index) ? 'secondary' : 'ghost'}
            aria-pressed={preview === Boolean(index)}
            onClick={() => {
              setSelection('')
              setPreview(Boolean(index))
            }}
          >
            {label}
          </Button>
        ))}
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
        {!props.wiki && scope === 'personal' && head.canManage && (
          <SourceWatchAction
            teamId={props.teamId}
            userId={ownerId}
            currentId={id}
            agents={props.choices.bots}
            onRevision={() => {
              if (!dirty) void session.reload()
            }}
            onLocate={(proposal) => {
              if (dirty || proposal.version !== version || proposal.sequence !== sequence)
                return false
              setPreview(false)
              revealWatchExcerpt(() => editor.current, proposal)

              return true
            }}
          />
        )}
        <Ask choices={props.choices} selection={excerpt} onAsk={props.onAsk} />
      </div>
      {preview ? (
        <div
          ref={reading}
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
