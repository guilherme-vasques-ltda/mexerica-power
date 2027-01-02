// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMemo, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { VersionDiff } from '../text-compare/VersionDiff'

import { useAuthorName } from './author'
import { readDocument } from './client'
import { fields, sameDraft } from './EditorDraft'
import { Clashes } from './EditorJoin'
import { offerJoin } from './mergeDraft'

import type { DriveChoices, DriveDoc } from './contract'
import type { Draft } from './EditorDraft'
import type { Session } from './EditorSession'

const details = (draft: Draft) =>
  [`/${draft.folder}`, ...(draft.template ? [t('Template')] : [])].join(' · ')
const versionText = (draft: Draft) => ({ ...fields(draft), details: details(draft) })

function Snapshot({ draft, label }: { draft: Draft; label: string }) {
  return (
    <section className="selectable min-w-0 flex-1 space-y-2 break-words">
      <h3 className="text-xs font-medium text-secondary">{label}</h3>
      <p className="font-semibold">{draft.title}</p>
      <p className="text-xs text-tertiary">{details(draft)}</p>
      <pre className="border-t border-line-control pt-3 font-mono text-[13px] leading-relaxed whitespace-pre-wrap">
        {draft.content}
      </pre>
    </section>
  )
}

export function History({
  session,
  choices,
  teamId,
  close,
}: {
  session: Session
  choices: DriveChoices
  teamId: string
  close: () => void
}) {
  const { head, draft, pending, editable, ready, update } = session
  const authorName = useAuthorName(choices)
  const [snapshot, setSnapshot] = useState<DriveDoc | null>(null)
  const [loading, setLoading] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const versions = head.versions
    .filter((entry) => entry.version < head.version)
    .sort((a, b) => b.version - a.version)
  const canRestore = ready && snapshot && !sameDraft(snapshot, draft)

  async function load(version: number) {
    setLoading(true)
    try {
      setSnapshot(await readDocument(teamId, head.id, version))
    } catch {
      toast.error(t('Could not load this version'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Modal open onClose={pending ? undefined : close} title={t('Version history')} width={850}>
      <div className="space-y-4 p-4 text-sm text-main">
        {versions.length ? (
          <div className="flex items-center gap-2">
            <AppSelect
              className="min-w-0 flex-1"
              ariaLabel={t('Compare with')}
              placeholder={t('Choose a version to compare')}
              disabled={loading || Boolean(pending)}
              value={String(snapshot?.version ?? '')}
              options={versions.map((entry) => ({
                value: String(entry.version),
                label: `v${String(entry.version)} · ${new Date(entry.createdAt).toLocaleString(locale)} · ${authorName(entry.author)} · ${entry.title}`,
              }))}
              onValueChange={(version) => void load(Number(version))}
            />
            {editable && (
              <Button
                size="sm"
                disabled={!canRestore || loading}
                onClick={() => setConfirming(true)}
              >
                {t('Restore version')}
              </Button>
            )}
          </div>
        ) : (
          <p className="text-secondary">{t('No earlier versions')}</p>
        )}
        {loading && <p role="status">{t('Loading…')}</p>}
        {snapshot ? (
          <section className="space-y-3">
            <h3 className="text-[13px] font-medium text-secondary">
              {session.dirty
                ? t('What changed from version {n} to your draft', { n: snapshot.version })
                : t('What changed from version {n} to the current version', {
                    n: snapshot.version,
                  })}
            </h3>
            <VersionDiff before={versionText(snapshot)} after={versionText(draft)} />
          </section>
        ) : (
          <Snapshot
            draft={draft}
            label={
              session.dirty ? t('Your draft') : t('Current version · v{n}', { n: head.version })
            }
          />
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        title={t('Restore version {n}?', { n: snapshot?.version ?? '' })}
        description={t('This creates a new version. The current version stays in the history.')}
        confirmLabel={t('Restore')}
        onClose={() => setConfirming(false)}
        onConfirm={async () => {
          if (
            snapshot &&
            canRestore &&
            (await update({ action: 'edit', ...fields(snapshot) }, true))
          )
            close()
        }}
      />
    </Modal>
  )
}

export function Conflict({ session }: { session: Session }) {
  const { draft, head, pending, editable, reload, discard, duplicate, valid, update } = session
  const [review, setReview] = useState(false)
  const [decision, setDecision] = useState<'discard' | 'replace' | null>(null)
  const replace = decision === 'replace'
  const offer = useMemo(
    () => (review ? offerJoin(session.base, draft, head, editable) : null),
    [review, session.base, draft, head, editable],
  )

  async function checkLatest() {
    if (await reload()) setReview(true)
  }

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line-control bg-surface-sunken px-4 py-2 text-xs">
      <span className="flex-1 text-warning">
        {t('The document has changed. Check the latest version.')}
      </span>
      <Button
        size="xs"
        variant="secondary"
        disabled={Boolean(pending)}
        // Keeps the focus while it reads, so closing the comparison gives it back.
        focusableWhenDisabled
        onClick={() => void checkLatest()}
      >
        {t('Check latest version')}
      </Button>
      <Modal
        open={review}
        width={850}
        title={t('Compare changes')}
        onClose={pending ? undefined : () => setReview(false)}
        footer={
          <div className="flex flex-wrap justify-end gap-2 p-4">
            <Button
              size="sm"
              variant="ghost"
              disabled={Boolean(pending)}
              onClick={() => setDecision('discard')}
            >
              {t('Discard draft')}
            </Button>
            <Button size="sm" variant="secondary" disabled={Boolean(pending)} onClick={duplicate}>
              {t('Duplicate to my Drive')}
            </Button>
            {editable && (
              <Button
                size="sm"
                variant={offer?.merged ? 'secondary' : undefined}
                disabled={Boolean(pending) || !valid}
                onClick={() => setDecision('replace')}
              >
                {t('Save my version')}
              </Button>
            )}
            {offer?.merged && (
              <Button size="sm" disabled={Boolean(pending)} onClick={() => void session.join()}>
                {t('Join both edits')}
              </Button>
            )}
          </div>
        }
      >
        <div className="space-y-4 p-4 text-sm text-main">
          {offer?.merged ? (
            <>
              <p>
                {t('Your changes and the changes in the current version are in different parts.')}
              </p>
              <VersionDiff before={versionText(head)} after={versionText(offer.merged)} />
            </>
          ) : (
            <>
              {offer && <Clashes clashes={offer.conflicts} version={head.version} />}
              <div
                className={offer ? 'flex gap-6 border-t border-line-control pt-4' : 'flex gap-6'}
              >
                <Snapshot draft={head} label={t('Current version · v{n}', { n: head.version })} />
                <Snapshot draft={draft} label={t('Your draft')} />
              </div>
            </>
          )}
        </div>
      </Modal>
      <ConfirmDialog
        open={Boolean(decision)}
        destructive
        title={
          replace
            ? t('Save your draft over version {n}?', { n: head.version })
            : t('Discard draft?')
        }
        description={
          replace
            ? t('This creates a new version. The current version stays in the history.')
            : t('Your unsaved changes will be lost.')
        }
        confirmLabel={replace ? t('Save my version') : t('Discard draft')}
        onClose={() => setDecision(null)}
        onConfirm={async () => {
          if (replace) await update({ action: 'edit', ...fields(draft) }, true)
          else discard()
          setReview(false)
        }}
      />
    </div>
  )
}
