// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Cloud, Plus } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'

import {
  roleLabel,
  sharedLabel,
  useSaveShared,
  useSharedDetail,
  useSharedDirectory,
} from './shared'
import { LocalSelections, ProjectGrants, SharedFields } from './SharedFields'

import type { SharedContent, SharedDirectory, SharedGrant, SharedProject } from './contract'
import type { ReactElement } from 'react'

type Target = { id: string; access?: boolean }
type Props = {
  teamId: string
  people: SharedDirectory['people']
  target: Target
  close: () => void
}

type FormProps = Props & { latest?: SharedProject; unavailable?: ReactElement }

function Form({ teamId, people, target, close, latest, unavailable }: FormProps) {
  // Stay on the reviewed revision when a background read sees a newer edit.
  const [original] = useState(latest)
  const [content, change] = useState<SharedContent>({
    name: original?.name ?? '',
    note: original?.note ?? '',
    decisions: original?.decisions ?? [],
  })
  const [grants, setGrants] = useState<SharedGrant[]>(original?.grants ?? [])
  const [confirm, removing] = useState(false)
  const save = useSaveShared(teamId, close)
  const stale = latest?.revision !== original?.revision || save.data?.conflict
  const readOnly = original?.role === 'reader'
  const invalid = !content.name.trim() || content.decisions.some((item) => !item.trim())
  const disabled = save.isPending || stale || (!target.access && invalid)

  // A failed read hides the project and keeps what was typed for when it answers again.
  if (unavailable) {
    if (confirm) removing(false)

    return unavailable
  }

  function submit() {
    if (!original) return save.mutate({ action: 'create', content, grants })
    const { id, revision } = original

    if (target.access) return save.mutate({ action: 'access', id, revision, grants })
    save.mutate({ action: 'edit', id, revision, content })
  }

  return (
    <Modal
      open
      onClose={save.isPending ? undefined : close}
      width={564}
      closeOnBackdrop={false}
      title={original ? sharedLabel(original) : t('Create synced project')}
      footer={
        <div className="flex items-center justify-end gap-2 px-5 py-4">
          {original?.role === 'owner' && target.access && (
            <Button
              size="sm"
              variant="ghost"
              className="mr-auto"
              disabled={save.isPending || stale}
              onClick={() => removing(true)}
            >
              {t('Delete synced project')}
            </Button>
          )}
          <Button size="sm" variant="secondary" disabled={save.isPending} onClick={close}>
            {readOnly ? t('Close') : t('Cancel')}
          </Button>
          {!readOnly && (
            <Button size="sm" disabled={disabled} onClick={submit}>
              {target.access ? t('Save access') : t('Save and sync')}
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-4 px-5 py-3 text-[13px] text-main">
        {stale && <p role="status">{t('Project settings changed. Reopen to review them.')}</p>}
        {!target.access && (
          <>
            {!readOnly && (
              <>
                <p className="text-secondary">
                  {t(
                    'Review the text below. Saving sends it to the server and makes it visible to everyone with project access.',
                  )}
                </p>
                <LocalSelections teamId={teamId} value={content} change={change} />
              </>
            )}
            <SharedFields value={content} change={change} readOnly={readOnly} />
          </>
        )}
        {(!original || target.access) && (
          <ProjectGrants grants={grants} change={setGrants} people={people} />
        )}
      </div>
      {confirm && original && (
        <AppAlertDialog
          open
          destructive
          title={t('Delete synced project?')}
          description={t(
            'Everyone loses access to this server copy. Local folders, private notes and files are kept.',
          )}
          onClose={() => removing(false)}
          onConfirm={() => {
            removing(false)
            if (!stale)
              save.mutate({ action: 'remove', id: original.id, revision: original.revision })
          }}
        />
      )}
    </Modal>
  )
}

function SharedDialog(props: Props) {
  const detail = useSharedDetail(props.teamId, props.target.id)

  if (!props.target.id) return <Form {...props} />
  const { data } = detail
  const failed = detail.isError || (props.target.access && data?.role !== 'owner')
  const unavailable = (
    <Modal open title={t('Synced projects')} onClose={props.close}>
      <div className="space-y-2 px-5 py-4 text-secondary">
        <p>{detail.isLoading ? t('Loading…') : t('Unavailable')}</p>
        {detail.isError && (
          <Button size="sm" onClick={() => void detail.refetch()}>
            {t('Retry')}
          </Button>
        )}
      </div>
    </Modal>
  )

  if (!data) return unavailable

  return <Form {...props} latest={data} unavailable={failed ? unavailable : undefined} />
}

function Directory({ teamId }: { teamId: string }) {
  const directory = useSharedDirectory(teamId)
  const [target, select] = useState<Target>()
  const items = directory.isError ? [] : (directory.data?.items ?? [])

  return (
    <section className="min-h-0 min-w-0 flex-1 overflow-y-auto p-5 text-[13px] text-main">
      <div className="mx-auto max-w-3xl space-y-4">
        <header className="flex flex-wrap items-center gap-2">
          <Cloud className="size-4 text-secondary" />
          <h2 className="mr-auto text-base font-semibold">{t('Synced projects')}</h2>
          <Button
            size="sm"
            variant="secondary"
            disabled={directory.isFetching}
            onClick={() => void directory.refetch()}
          >
            {t('Refresh')}
          </Button>
          <Button
            size="sm"
            disabled={!directory.data || directory.isError}
            onClick={() => select({ id: '' })}
          >
            <Plus className="size-4" />
            {t('Create synced project')}
          </Button>
        </header>
        <p className="leading-relaxed text-secondary">
          {t(
            'Sync selected notes and decisions across your devices. To use them in private tasks, link the synced project in the local project settings on each device.',
          )}
        </p>
        {directory.isLoading && <p>{t('Loading…')}</p>}
        {directory.isError && (
          <Button variant="secondary" size="sm" onClick={() => void directory.refetch()}>
            {t('Retry')}
          </Button>
        )}
        {!items.length && directory.isSuccess && (
          <p className="text-secondary">{t('No synced projects yet.')}</p>
        )}
        <div className="divide-y divide-line-control">
          {items.map((item) => (
            <div key={item.id} className="flex flex-wrap items-center gap-2 py-3">
              <div className="mr-auto min-w-0">
                <h3 className="truncate font-medium">{sharedLabel(item)}</h3>
                <span className="text-xs text-secondary">{roleLabel(item.role)}</span>
              </div>
              {item.role === 'owner' && (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => select({ id: item.id, access: true })}
                >
                  {t('Manage access')}
                </Button>
              )}
              <Button size="xs" variant="secondary" onClick={() => select({ id: item.id })}>
                {t('Open')}
              </Button>
            </div>
          ))}
        </div>
        {target && (
          <SharedDialog
            teamId={teamId}
            target={target}
            people={directory.data?.people ?? []}
            close={() => select(undefined)}
          />
        )}
      </div>
    </section>
  )
}

export function SharedProjects({ teamId }: { teamId: string }) {
  const user = useCurrentUser()

  return user?.id ? <Directory key={`${teamId}:${user.id}`} teamId={teamId} /> : null
}
