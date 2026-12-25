import { useMutation, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { History } from 'lucide-react'
import { useState } from 'react'

import { parseAtlasError } from '../../api/errors'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { LoadFailed } from '../../views/settings/shared'
import { ModalBody, ModalEmpty, ModalFooter } from '../dialog/ModalLayout'
import { commentDateLabel } from '../projects-area/deliverables/labels'
import { VersionDiff } from '../text-compare/VersionDiff'

import type {
  InstructionSource,
  InstructionVersion,
} from '../../../shared/mexerica/instruction-versions'

function sourceText(source: InstructionSource | undefined): string {
  switch (source) {
    case 'person':
      return t('Edited by you')
    case 'card':
      return t('Asked by the Bot, approved by you')
    case 'bot':
      return t('Written by the Bot')
    case 'import':
      return t('Imported')
    case 'restore':
      return t('Restored by you')
    case 'earlier':
      return t('From before the history')
    case undefined:
      return ''
  }
}

type Props = {
  teamId: string
  sessionId: string
  /** The editor holds changes not saved yet, which a restore would throw away. */
  unsaved: boolean
  onRestored: (instructions: string) => void
}

/** Opens a Bot's earlier instructions, where the server keeps them; an older one shows nothing. */
export function InstructionVersions(props: Props) {
  const [open, setOpen] = useState(false)
  const offer = useQuery(
    {
      queryKey: [...queryKeys.team(props.teamId), 'instruction-versions-offer'],
      queryFn: () => window.api.mexericaInstructionVersionsOffered(),
      retry: false,
    },
    queryClient,
  )

  if (offer.data !== true) return null

  return (
    <>
      <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <History aria-hidden className="size-3.5" />
        {t('Versions')}
      </Button>
      {open && <VersionsDialog {...props} onClose={() => setOpen(false)} />}
    </>
  )
}

// The texts are private and change elsewhere, so they are read on opening and not kept after.
const fresh = { staleTime: 0, gcTime: 0 }

function useVersionText(key: readonly unknown[], bot: Props, revision: number | undefined) {
  const { teamId, sessionId } = bot

  return useQuery(
    {
      queryKey: [...key, revision],
      queryFn: () =>
        window.api.mexericaInstructionVersion({ teamId, sessionId, revision: revision ?? 0 }),
      enabled: revision !== undefined,
      ...fresh,
    },
    queryClient,
  )
}

function VersionsDialog(props: Props & { onClose: () => void }) {
  const { teamId, sessionId, unsaved, onRestored, onClose } = props
  const [picked, setPicked] = useState<number>()
  const [confirming, setConfirming] = useState(false)
  const key = [...queryKeys.team(teamId), 'instruction-versions', sessionId]
  const versions = useQuery(
    {
      queryKey: key,
      queryFn: () => window.api.mexericaInstructionVersions({ teamId, sessionId }),
      ...fresh,
    },
    queryClient,
  )
  const [current, ...earlier] = versions.data ?? []
  const chosen = picked ?? earlier.at(0)?.revision
  const now = useVersionText(key, props, current?.revision)
  const then = useVersionText(key, props, chosen)
  const restore = useMutation(
    {
      mutationFn: (request: { revision: number; expectedRevision: number }) =>
        window.api.mexericaRestoreInstructions({ teamId, sessionId, ...request }),
      onSuccess: (saved, { revision }) => {
        onRestored(saved.instructions)
        toast.success(t('Version {n} restored', { n: revision }))
        onClose()
      },
      onError: (error) => {
        if (parseAtlasError(error).code !== 'conflict') {
          toast.apiError(t('Could not restore this version'), error)

          return
        }
        toast.error(t('The instructions changed elsewhere. Check the versions again.'))
        setPicked(undefined)
        void versions.refetch()
      },
    },
    queryClient,
  )
  const same = Boolean(now.data && then.data && now.data.instructions === then.data.instructions)
  const blocked = unsaved ? t('Save or undo your edits before restoring a version.') : undefined
  const ready = Boolean(now.data && then.data) && !same && !unsaved && !restore.isPending
  const failed = versions.isError
  const unread = now.isError || then.isError

  return (
    <Modal
      open
      title={t('Instruction versions')}
      description={t('Each change keeps the text it replaced. Only you see these versions.')}
      width={760}
      onClose={restore.isPending ? undefined : onClose}
      footer={
        <ModalFooter status={blocked}>
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            {t('Close')}
          </Button>
          {earlier.length > 0 && (
            <Button type="button" size="sm" disabled={!ready} onClick={() => setConfirming(true)}>
              {t('Restore version')}
            </Button>
          )}
        </ModalFooter>
      }
    >
      <ModalBody>
        {failed && (
          <LoadFailed
            message={t('Could not load the history')}
            onRetry={() => {
              void versions.refetch()
            }}
          />
        )}
        {!failed && versions.isPending && <p role="status">{t('Loading…')}</p>}
        {versions.data && earlier.length === 0 && (
          <ModalEmpty title={t('No earlier versions')}>
            {t('The next change to the instructions keeps the current text here.')}
          </ModalEmpty>
        )}
        {!failed && current && earlier.length > 0 && (
          // Each side scrolls on its own, so a version far down the list never hides what it changes.
          <div className="flex max-h-[calc(80vh-190px)] gap-5">
            <VersionList
              rows={[current, ...earlier]}
              current={current.revision}
              chosen={chosen}
              onPick={setPicked}
            />
            <section
              key={chosen}
              aria-live="polite"
              className="min-w-0 flex-1 space-y-2 overflow-y-auto scrollbar-thin"
            >
              <h3 className="text-[12.5px] font-medium text-secondary">
                {t('What changed from version {n} to the current version', { n: chosen ?? '' })}
              </h3>
              {same && (
                <p className="text-[12.5px] text-tertiary">
                  {t('This version has the same text as the current one.')}
                </p>
              )}
              {unread && (
                <LoadFailed
                  message={t('Could not load this version')}
                  onRetry={() => {
                    if (now.isError) void now.refetch()
                    if (then.isError) void then.refetch()
                  }}
                />
              )}
              {!unread && then.data && now.data && (
                <VersionDiff
                  before={{ title: '', content: then.data.instructions }}
                  after={{ title: '', content: now.data.instructions }}
                />
              )}
              {!unread && !(then.data && now.data) && <p role="status">{t('Loading…')}</p>}
            </section>
          </div>
        )}
      </ModalBody>
      <ConfirmDialog
        open={confirming}
        title={t('Restore version {n}?', { n: chosen ?? '' })}
        description={t(
          'The Bot follows this text from its next message. The current text stays in the versions, and nothing else about the Bot changes.',
        )}
        confirmLabel={t('Restore')}
        onClose={() => setConfirming(false)}
        onConfirm={() => {
          if (chosen !== undefined && current)
            restore.mutate({ revision: chosen, expectedRevision: current.revision })
        }}
      />
    </Modal>
  )
}

function VersionList({
  rows,
  current,
  chosen,
  onPick,
}: {
  rows: InstructionVersion[]
  current: number
  chosen: number | undefined
  onPick: (revision: number) => void
}) {
  return (
    <ol
      aria-label={t('Instruction versions')}
      className="w-[220px] shrink-0 space-y-1 overflow-y-auto p-px scrollbar-thin"
    >
      {rows.map(({ revision, source, createdAt }) => (
        <li key={revision}>
          <button
            type="button"
            aria-current={revision === chosen ? 'true' : undefined}
            disabled={revision === current}
            onClick={() => onPick(revision)}
            className={clsx(
              'w-full rounded-lg px-2.5 py-2 text-left outline-none transition-colors hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus disabled:cursor-default disabled:hover:bg-transparent',
              revision === chosen && 'bg-state-selected',
            )}
          >
            <span className="block text-[12.5px] font-medium text-main">
              {revision === current
                ? t('Current version · v{n}', { n: revision })
                : `v${String(revision)}`}
            </span>
            <span className="block text-[12px] text-tertiary">
              {[sourceText(source), createdAt && commentDateLabel(createdAt)]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </button>
        </li>
      ))}
    </ol>
  )
}
