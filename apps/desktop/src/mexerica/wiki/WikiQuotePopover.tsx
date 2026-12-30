import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { QuotePopover } from '../chat-quote/QuotePopover'
import { createDocument, driveAccessRejected } from '../drive/client'
import { openDriveDocument } from '../drive/open'
import { addNote, editNote, request } from '../projects/client'
import { NOTE_LIMITS } from '../projects/contract'
import { refreshProjectWiki } from '../projects/decision-queries'
import { projectNotesQuery, useCapability } from '../projects/queries'
import type { Capture, NoteKind, ProjectNote } from '../projects/note-contract'
import type { ComponentProps } from 'react'

type Selection = { messageId: string; text: string }
type Place = { id: string; name: string; capture: Capture }
type Options = { project?: Place; company?: Capture }
type Props = ComponentProps<typeof QuotePopover> & {
  teamId?: string
  sessionId: string
  externalDirect?: boolean
}

export function WikiQuotePopover({ teamId, sessionId, externalDirect, ...props }: Props) {
  const userId = useCurrentUser()?.id
  const enabled = useCapability(teamId, 'projectWiki')
  const drive = useCapability(teamId, 'wikiSelection')

  if (externalDirect || !teamId || !userId || !(enabled || drive) || !props.active)
    return <QuotePopover {...props} />

  return (
    <ScopedSelection
      key={JSON.stringify([teamId, userId, sessionId])}
      {...props}
      teamId={teamId}
      userId={userId}
      sessionId={sessionId}
    />
  )
}

function ScopedSelection({
  teamId,
  userId,
  sessionId,
  ...props
}: Props & { userId: string; teamId: string }) {
  const [picked, pick] = useState<Selection & { nonce: string }>()

  return (
    <>
      <QuotePopover {...props} onSave={(s) => pick({ ...s, nonce: crypto.randomUUID() })} />
      {picked && (
        <SaveSelection
          key={picked.nonce}
          userId={userId}
          teamId={teamId}
          sessionId={sessionId}
          selection={picked}
          close={() => pick(undefined)}
        />
      )}
    </>
  )
}

function SaveSelection({
  teamId,
  userId,
  sessionId,
  selection,
  close,
}: {
  teamId: string
  userId: string
  sessionId: string
  selection: Selection & { nonce: string }
  close: () => void
}) {
  const { text, messageId, nonce } = selection
  const [revoked, revoke] = useState(false)
  const preview = useQuery(
    {
      enabled: !revoked,
      queryKey: ['wiki-selection', teamId, userId, nonce],
      queryFn: async () =>
        (await request(teamId, { kind: 'wikiSelection', sessionId, messageId, text })) as Options,
      gcTime: 0,
      retry: false,
      refetchInterval: 15_000,
      refetchOnWindowFocus: true,
    },
    queryClient,
  )
  // Keep the original audience and receipt. A refresh must not redirect a pending
  // project note to Drive or renew a receipt that may already have been used.
  const [original, remember] = useState<Options>()
  const { project, company } = original ?? preview.data ?? {}

  if (!original && preview.data) remember(preview.data)
  if (
    !revoked &&
    (driveAccessRejected(preview.error) ||
      (preview.data &&
        ((project && preview.data.project?.id !== project.id) ||
          (company && !preview.data.company))))
  )
    revoke(true)

  const [personal, choose] = useState(false)
  const page = Boolean(company && (personal || !project))
  const [kind, change] = useState<NoteKind>('decision')
  const [target, append] = useState<ProjectNote>()
  const [title, name] = useState('')
  const [content, edit] = useState(text)
  const [busy, setBusy] = useState(false)

  const notes = useQuery(
    {
      ...projectNotesQuery(teamId, userId, project?.id ?? '', 'active'),
      enabled: Boolean(project && !page && !revoked),
    },
    queryClient,
  )
  const limit = page ? 250000 : NOTE_LIMITS[target?.kind ?? kind]
  const after = target ? target.text + '\n' + content.trim() : content.trim()
  const live =
    !target ||
    (!notes.isError &&
      notes.data?.some(
        (row) =>
          row.id === target.id &&
          row.version === target.version &&
          row.canManage &&
          !row.structured,
      ))
  const valid =
    live &&
    !!content.trim() &&
    after.length <= limit &&
    (!page || (!!title.trim() && title.trim().length <= 160))
  const available = !revoked && !!(project || company) && !preview.isError
  // The server read the excerpt and found no Wiki whose readers may all see this conversation.
  const isPrivate = !revoked && !preview.isError && !!original && !available

  async function save() {
    if (!valid || busy || !available) return
    setBusy(true)
    try {
      if (page && company) {
        const doc = await createDocument(teamId, {
          scope: 'personal',
          folder: '',
          template: false,
          title: title.trim(),
          content: after,
          capture: company,
        })

        close()
        openDriveDocument(teamId, doc.id)
      } else if (project) {
        const draft = { kind: target?.kind ?? kind, text: after, capture: project.capture }

        if (target) await editNote(teamId, project.id, target, draft)
        else await addNote(teamId, project.id, draft)
        await refreshProjectWiki({ teamId, userId, projectId: project.id })
        close()
      }
    } catch (error) {
      if (driveAccessRejected(error)) {
        revoke(true)

        return
      }
      toast.apiError(page ? t('Could not save to Drive') : t('Could not save the note'), error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open title={t('Wiki')} onClose={busy ? undefined : close} width={580}>
      <div className="max-h-[72vh] space-y-3 overflow-auto p-4 text-sm">
        {preview.isPending ? (
          <p>{t('Loading…')}</p>
        ) : !available ? (
          <p role="alert">
            {isPrivate
              ? t(
                  'This conversation is private. Share it with the team to save excerpts to the Wiki.',
                )
              : t('Selection unavailable. Select the original again.')}
          </p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              {project && (
                <Button
                  size="sm"
                  variant={page ? 'secondary' : 'primary'}
                  disabled={busy}
                  onClick={() => choose(false)}
                >
                  {t('Project')} · {project.name}
                </Button>
              )}
              {company && (
                <Button
                  size="sm"
                  variant={page ? 'primary' : 'secondary'}
                  disabled={busy}
                  onClick={() => {
                    choose(true)
                    append(undefined)
                  }}
                >
                  {t('Team Wiki')} · {t('Only me')}
                </Button>
              )}
            </div>
            <p>
              {page
                ? t('Save a private copy in Drive. Publish separately after review.')
                : t(
                    'Everyone who sees this project can read the saved copy, even if the conversation changes.',
                  )}
            </p>
            {page ? (
              <input
                className={fieldClass + ' w-full'}
                aria-label={t('Title')}
                placeholder={t('Title')}
                disabled={busy}
                value={title}
                onChange={(e) => name(e.target.value)}
              />
            ) : (
              <AppSelect
                ariaLabel={t('Save to')}
                disabled={busy}
                value={target?.id ?? kind}
                onValueChange={(value) => {
                  const note = notes.data?.find(
                    (n) => n.id === value && n.canManage && !n.structured,
                  )

                  append(note)
                  if (value === 'note' || value === 'decision') change(value)
                }}
                options={[
                  { value: 'decision', label: t('Decision') },
                  { value: 'note', label: t('New note') },
                  ...(notes.isError ? [] : (notes.data ?? []))
                    .filter((n) => n.canManage && !n.structured)
                    .map((n) => ({ value: n.id, label: n.text })),
                ]}
              />
            )}
            {target && live && (
              <div>
                <h4>{t('Before')}</h4>
                <p className="whitespace-pre-wrap break-words">{target.text}</p>
              </div>
            )}
            <textarea
              className={fieldClass + ' w-full resize-y p-2'}
              rows={5}
              aria-label={t('Quote')}
              disabled={busy}
              value={content}
              onChange={(e) => edit(e.target.value)}
            />
            {target && live && (
              <div>
                <h4>{t('After')}</h4>
                <p className="whitespace-pre-wrap break-words">{after}</p>
              </div>
            )}
            {!live && <p role="alert">{t('Selection unavailable. Select the original again.')}</p>}
            <div className="flex items-center justify-between">
              <span role="status">
                {after.length} / {limit}
              </span>
              <Button size="sm" disabled={!valid || busy} onClick={() => void save()}>
                {page ? t('Save to Drive') : t('Save')}
              </Button>
            </div>
          </>
        )}
        <Button variant="ghost" size="sm" disabled={busy} onClick={close}>
          {t('Cancel')}
        </Button>
      </div>
    </Modal>
  )
}
