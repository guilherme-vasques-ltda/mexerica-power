// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { webhooksQuery } from '../../lib/query/webhooks'
import { SigningSecretDialog } from '../../mexerica/webhooks/SigningSecretDialog'

import { AdminOnlyHint, LoadFailed, SectionHeader } from './shared'
import { WebhookCard } from './WebhookCard'
import { WebhookEditorDialog } from './WebhookEditorDialog'

import type { AtlasTeam } from '../../types'
import type { TeamWebhook, WebhookInput, WebhookListing } from '../../types/webhooks'
import type { WebhookEditorTarget } from './WebhookEditorDialog'

const MAX_WEBHOOKS = 20

function WebhookDialogs({
  editor,
  events,
  revealedSecret,
  rotating,
  deleting,
  onCloseEditor,
  onSubmit,
  onCloseSecret,
  onConfirmRotate,
  onCloseRotate,
  onConfirmDelete,
  onCloseDelete,
}: {
  editor: WebhookEditorTarget
  events: WebhookListing['events']
  revealedSecret: string | null
  rotating: TeamWebhook | null
  deleting: TeamWebhook | null
  onCloseEditor: () => void
  onSubmit: (input: WebhookInput) => Promise<void>
  onCloseSecret: () => void
  onConfirmRotate: (hook: TeamWebhook) => Promise<void>
  onCloseRotate: () => void
  onConfirmDelete: (hook: TeamWebhook) => Promise<void>
  onCloseDelete: () => void
}) {
  return (
    <>
      <WebhookEditorDialog
        target={editor}
        events={events}
        onClose={onCloseEditor}
        onSubmit={onSubmit}
      />
      <SigningSecretDialog secret={revealedSecret} onClose={onCloseSecret} />
      <ConfirmDialog
        open={rotating !== null}
        title={t('Rotate signing secret')}
        description={t(
          'Generate a new signing secret for “{title}”? The previous secret stays valid for 24 hours so receivers can switch without downtime.',
          { title: rotating?.name ?? '' },
        )}
        confirmLabel={t('Rotate secret')}
        onConfirm={() => (rotating ? onConfirmRotate(rotating) : undefined)}
        onClose={onCloseRotate}
      />
      <ConfirmDialog
        open={deleting !== null}
        title={t('Delete webhook')}
        description={t('Delete “{title}”? Nuphos stops sending events to it.', {
          title: deleting?.name ?? '',
        })}
        confirmLabel={t('Delete')}
        destructive
        onConfirm={() => (deleting ? onConfirmDelete(deleting) : undefined)}
        onClose={onCloseDelete}
      />
    </>
  )
}

export function WebhooksSection({ team }: { team: AtlasTeam | undefined }) {
  const teamId = team?.id ?? ''
  const isAdmin = team?.role === 'ADMINISTRATOR'
  const listing = useQuery({ ...webhooksQuery(teamId), enabled: Boolean(teamId) && isAdmin })
  const queryClient = useQueryClient()
  const [editor, setEditor] = useState<WebhookEditorTarget>(null)
  const [deleting, setDeleting] = useState<TeamWebhook | null>(null)
  const [rotating, setRotating] = useState<TeamWebhook | null>(null)
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.webhooks(teamId) })

  async function run(hook: TeamWebhook, title: string, action: () => Promise<unknown>) {
    setBusyId(hook.id)
    try {
      await action()
    } catch (err) {
      toast.apiError(title, err)
    } finally {
      setBusyId(null)
      void refresh()
    }
  }

  const toggle = (hook: TeamWebhook, enabled: boolean) =>
    run(hook, t('Couldn’t update the webhook'), () =>
      api.atlasUpdateWebhook(teamId, hook.id, { enabled }),
    )

  const test = (hook: TeamWebhook) =>
    run(hook, t('Couldn’t send the test event'), async () => {
      const result = await api.atlasTestWebhook(teamId, hook.id)

      if (result.ok) toast.success(t('Test event delivered'), `HTTP ${String(result.status)}`)
      else toast.error(t('The endpoint did not accept the test event'), result.error ?? undefined)
    })

  const remove = (hook: TeamWebhook) =>
    run(hook, t('Couldn’t delete the webhook'), async () => {
      await api.atlasDeleteWebhook(teamId, hook.id)
      toast.success(t('Webhook deleted'))
    })

  const rotateSecret = (hook: TeamWebhook) =>
    run(hook, t('Couldn’t rotate the signing secret'), async () => {
      const res = await api.atlasRotateWebhookSecret(teamId, hook.id)

      if (res.signingSecret) setRevealedSecret(res.signingSecret)
    })

  const reauthorize = (hook: TeamWebhook) =>
    run(hook, t('Couldn’t re-authorize the webhook'), async () => {
      await api.atlasUpdateWebhook(teamId, hook.id, { reauthorize: true })
      toast.success(t('Webhook re-authorized'))
    })

  async function submit(input: WebhookInput) {
    let result = null

    if (editor === 'new') result = await api.atlasCreateWebhook(teamId, input)
    else if (editor) result = await api.atlasUpdateWebhook(teamId, editor.id, input)
    toast.success(t('Webhook saved'))
    if (result?.signingSecret) setRevealedSecret(result.signingSecret)
    void refresh()
  }

  const hooks = listing.data?.webhooks ?? []

  return (
    <div>
      <SectionHeader
        title={t('Webhooks')}
        description={t(
          'A conversation started by nuphos_ask with a webhook_id sends that webhook a POST request when it finishes a reply, fails, needs input, or it or one of its Tasks reports back, so your own systems can follow up without polling.',
        )}
      />
      {team && !isAdmin && <AdminOnlyHint teamId={team.id} />}
      {isAdmin && listing.isPending && (
        <div aria-busy="true" className="h-16 animate-pulse rounded-xl bg-surface-muted" />
      )}
      {isAdmin && listing.isError && !listing.data && (
        <LoadFailed message={t('Couldn’t load webhooks.')} onRetry={() => void listing.refetch()} />
      )}
      {listing.data && (
        <section>
          <div className="mb-3 flex justify-end">
            <Button
              type="button"
              size="sm"
              disabled={hooks.length >= MAX_WEBHOOKS}
              onClick={() => setEditor('new')}
            >
              + {t('Add webhook')}
            </Button>
          </div>
          {hooks.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line-control p-6 text-sm text-tertiary">
              {t('No webhooks yet.')}
            </p>
          ) : (
            <div className="space-y-3">
              {hooks.map((hook) => (
                <WebhookCard
                  key={hook.id}
                  hook={hook}
                  busy={busyId === hook.id}
                  onToggle={(enabled) => void toggle(hook, enabled)}
                  onTest={() => void test(hook)}
                  onRotateSecret={() => setRotating(hook)}
                  onReauthorize={() => void reauthorize(hook)}
                  onEdit={() => setEditor(hook)}
                  onDelete={() => setDeleting(hook)}
                />
              ))}
            </div>
          )}
        </section>
      )}
      <WebhookDialogs
        editor={editor}
        events={listing.data?.events ?? []}
        revealedSecret={revealedSecret}
        rotating={rotating}
        deleting={deleting}
        onCloseEditor={() => setEditor(null)}
        onSubmit={submit}
        onCloseSecret={() => setRevealedSecret(null)}
        onConfirmRotate={rotateSecret}
        onCloseRotate={() => setRotating(null)}
        onConfirmDelete={remove}
        onCloseDelete={() => setDeleting(null)}
      />
    </div>
  )
}
