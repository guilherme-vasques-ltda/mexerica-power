// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  ArrowLeft,
  BookOpen,
  Copy,
  Download,
  Ellipsis,
  History as HistoryIcon,
  MessageSquare,
  Users,
} from 'lucide-react'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { t } from '../../i18n'

import { WikiPanel } from './WikiPanel'
import { History } from './EditorHistory'
import { Comments, Sharing } from './EditorPanels'

import type { EditorProps } from './contract'
import type { Session } from './EditorSession'

type Action = 'archive' | 'restore' | 'publish' | 'unpublish' | 'close'
type Panel = 'wiki' | 'history' | 'share' | 'comments'
type Props = Pick<EditorProps, 'wiki' | 'choices' | 'teamId' | 'onClose' | 'sharing'> & {
  session: Session
  selection: string
  moves: boolean
}

function confirmation(version: number) {
  return {
    publish: [
      t('Publish version {n} to the team Wiki?', { n: version }),
      t(
        'Everyone on the team will be able to read this snapshot, including people without access to the document. Later edits stay separate until you publish again.',
      ),
      t('Publish'),
    ],
    unpublish: [
      t('Remove from the Wiki?'),
      t('The team will lose access to the published snapshot. Document access stays the same.'),
      t('Unpublish'),
    ],
    archive: [
      t('Archive document?'),
      t('Editing will be disabled until you restore the document.'),
      t('Archive'),
    ],
    restore: [t('Restore document?'), t('The document will return to Drive.'), t('Restore')],
    close: [t('Discard draft?'), t('Your unsaved changes will be lost.'), t('Discard draft')],
  }
}

function status(session: Session, wiki: boolean) {
  if (wiki) return t('Team Wiki')
  if (session.pending === 'edit' || session.pending === 'join') return t('Saving…')
  if (session.head.archived) return t('Archived')
  if (!session.editable) return t('Read only')
  if (session.failed) return t('Save failed')
  if (session.dirty && !session.valid) return t('Check the title and folder.')
  if (session.dirty) return t('Unsaved changes')

  return t('Saved')
}

export function EditorActions({
  session,
  selection,
  wiki,
  choices,
  teamId,
  onClose,
  moves,
  sharing,
}: Props) {
  const { head, editable, dirty, pending, ready, save, update, canSave } = session
  const [dialog, setDialog] = useState<{
    action: Action
    version: number
    sequence?: number
    conflict: number
  } | null>(null)
  const [panel, setPanel] = useState<Panel | null>(sharing ? 'share' : null)

  function ask(action: Action) {
    if (action === 'close') session.setClosing(true)
    setDialog({
      action,
      version: head.version,
      sequence: head.sequence,
      conflict: session.manageConflict,
    })
  }
  const close = () => setPanel(null)
  const shared = { session, choices, close }
  const published = head.publishedVersion != null
  const hasSequence = typeof head.sequence === 'number'
  const publishable = !wiki && hasSequence && !head.archived && head.canPublish
  const manageable = !wiki && hasSequence && head.canManage
  const canShare = manageable && head.scope === 'personal' && !head.archived

  if (panel === 'wiki' && !wiki && !publishable) close()
  const busy = Boolean(pending)
  const copy = dialog && confirmation(dialog.version)[dialog.action]

  const stale =
    dialog &&
    dialog.action !== 'close' &&
    (((dialog.action === 'publish' || dialog.action === 'unpublish') && !publishable) ||
      dialog.version !== head.version ||
      dialog.sequence !== head.sequence ||
      dialog.conflict !== session.manageConflict)

  async function perform() {
    if (!dialog || pending) return
    if (dialog.action === 'close') {
      session.discard()
      onClose()
    } else if (ready && !stale && dialog.sequence !== undefined) {
      if (await update({ action: dialog.action, expectedSequence: dialog.sequence }))
        setDialog(null)
    }
  }

  return (
    <header className="flex flex-wrap items-center gap-1 border-b border-line-control px-3 py-2">
      <IconButton
        label={t('Back')}
        icon={<ArrowLeft />}
        disabled={busy}
        onClick={() => (dirty ? ask('close') : onClose())}
      />
      <div role="status" className="mr-auto px-1 text-xs text-secondary">
        {status(session, wiki)} · v{head.version}
        {!wiki && published && ` · Wiki v${String(head.publishedVersion)}`}
      </div>
      {editable && (
        <Button size="xs" variant="secondary" disabled={!canSave} onClick={save}>
          {t('Save')}
        </Button>
      )}
      {!wiki && (
        <>
          <Button size="xs" variant="ghost" onClick={() => setPanel('comments')}>
            <MessageSquare className="size-3.5" />
            {t('Comments')} · {head.comments.length}
          </Button>
          <IconButton
            label={t('Version history')}
            icon={<HistoryIcon />}
            onClick={() => setPanel('history')}
          />
        </>
      )}
      {canShare && (
        <IconButton
          label={t('Share document')}
          icon={<Users />}
          disabled={!ready}
          onClick={() => setPanel('share')}
        />
      )}
      {head.references && (wiki || publishable) && (
        <Button size="xs" variant="secondary" onClick={() => setPanel('wiki')}>
          {t('Citations')}
          {!wiki && head.needsReview && <strong> · {t('Needs review')}</strong>}
        </Button>
      )}
      {panel === 'wiki' && (
        <WikiPanel
          key={JSON.stringify([teamId, head.id, head.sequence, head.edition])}
          session={session}
          teamId={teamId}
          wiki={wiki}
          close={close}
        />
      )}
      {publishable && (
        <Button
          size="xs"
          disabled={!ready || head.publishedVersion === head.version}
          onClick={() => ask('publish')}
        >
          <BookOpen className="size-3.5" />
          {published ? t('Update Wiki') : t('Publish to Wiki')}
        </Button>
      )}
      <DocumentMenu
        session={session}
        manageable={manageable}
        movable={moves && hasSequence && Boolean(head.canMove) && !head.payerLeft}
        ask={ask}
      />
      {panel === 'comments' && !wiki && <Comments {...shared} selection={selection} />}
      {panel === 'history' && !wiki && <History {...shared} teamId={teamId} />}
      {panel === 'share' && canShare && <Sharing {...shared} teamId={teamId} />}
      {dialog && !stale && copy && (
        <ConfirmDialog
          open
          title={copy[0]}
          description={copy[1]}
          confirmLabel={copy[2]}
          destructive={
            dialog.action === 'close' ||
            dialog.action === 'archive' ||
            dialog.action === 'unpublish'
          }
          onClose={() => {
            session.setClosing(false)
            setDialog(null)
          }}
          onConfirm={perform}
        />
      )}
    </header>
  )
}

function DocumentMenu({
  session,
  manageable,
  movable,
  ask,
}: {
  session: Session
  manageable: boolean
  movable: boolean
  ask: (action: Action) => void
}) {
  const { head, draft, editable, dirty, pending, ready, update } = session
  const busy = Boolean(pending)
  const published = head.publishedVersion != null

  return (
    <Menu>
      <MenuTrigger
        aria-label={t('More actions')}
        className="rounded-md p-1.5 text-secondary hover:bg-state-hover"
      >
        <Ellipsis className="size-4" />
      </MenuTrigger>
      <MenuContent align="end">
        <MenuItem icon={<Download className="size-4" />} onClick={() => void session.download()}>
          {t('Export Markdown (.md)')}
        </MenuItem>
        <MenuItem
          disabled={busy || (dirty && !session.conflict && !session.failed)}
          icon={<Copy className="size-4" />}
          onClick={session.duplicate}
        >
          {t('Duplicate to my Drive')}
        </MenuItem>
        {editable && (
          <MenuItem
            disabled={!ready}
            onClick={() =>
              void update({ action: 'edit', ...draft, template: !draft.template }, true)
            }
          >
            {draft.template ? t('Remove from templates') : t('Save as template')}
          </MenuItem>
        )}
        {movable && (
          <MenuItem disabled={!ready} onClick={() => void session.move()}>
            {t('Move to my place')}
          </MenuItem>
        )}
        {manageable && published && (
          <MenuItem disabled={!ready} onClick={() => ask('unpublish')}>
            {t('Unpublish')}
          </MenuItem>
        )}
        {manageable && (
          <MenuItem disabled={!ready} onClick={() => ask(head.archived ? 'restore' : 'archive')}>
            {head.archived ? t('Restore') : t('Archive')}
          </MenuItem>
        )}
      </MenuContent>
    </Menu>
  )
}
