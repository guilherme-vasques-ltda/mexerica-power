import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { BotMotion } from '../chat/BotMotion'
import { ModalBody } from '../dialog/ModalLayout'

import { ChatImageConsent } from './ChatImageConsent'
import { CHAT_IMAGE_LIMIT } from './chatImageCopy'
import { chatImageChoices, chatImageDirectQuery, chatImageMetaQuery } from './chatImageDirect'
import { ChatImageDirectConsent } from './ChatImageDirectConsent'
import { ChatImageForm } from './ChatImageForm'
import { ChatImageList } from './ChatImageList'
import { ChatImageMetaForm, ChatImageMetaRow } from './ChatImageMeta'
import { ChatImagePreview } from './ChatImagePreview'
import { ChatImageProgress } from './ChatImageProgress'
import { chatImageCatalogQuery } from './chatImageQuery'
import { useChatImageReferences } from './useChatImageReferences'
import { useChatImageRequest } from './useChatImageRequest'

import type { ChatImageScope } from '../../../shared/mexerica/chat-images'
import type { ChatImageReferenceItem } from './ChatImageAdvancedControls'
import type { ChatImageFormValue } from './chatImageDraft'

type View =
  | { kind: 'list' }
  | { kind: 'image'; id: string; comparisonSourceId?: string }
  | { kind: 'form'; sourceId?: string }
  | { kind: 'meta' }

/** Create or edit images: the conversation's own images, kept only on this computer. */
export function ChatImageStudio({
  scope,
  onClose,
}: {
  scope: ChatImageScope
  onClose: () => void
}) {
  const options = chatImageCatalogQuery(scope)
  const catalog = useQuery(options, queryClient)
  const direct = useQuery(chatImageDirectQuery(scope), queryClient)
  const meta = useQuery(chatImageMetaQuery(scope), queryClient)
  const request = useChatImageRequest(scope)
  const references = useChatImageReferences(scope)
  const [view, setView] = useState<View>({ kind: 'list' })
  const providers = catalog.data?.providers ?? []
  const offers = direct.data ?? []
  const attachments = catalog.data?.attachments ?? []
  const gallery: ChatImageReferenceItem[] = attachments.map(({ id }, index) => ({
    id,
    kind: 'gallery',
    label: t('Image {number}', { number: index + 1 }),
  }))
  const [form, setForm] = useState<ChatImageFormValue>({ providerId: '', model: '', prompt: '' })
  const full = attachments.length >= CHAT_IMAGE_LIMIT
  const creating = chatImageChoices(providers, offers, 'create')
  const editing = chatImageChoices(providers, offers, 'edit')
  const canCreate = creating.length > 0 && !full
  const canEdit = editing.length > 0 && !full
  const refresh = () => queryClient.invalidateQueries({ queryKey: options.queryKey })
  const consent = view.kind === 'form' && (request.phase === 'ready' || request.phase === 'running')
  const consentOperation = request.advancedQuote?.operation ?? request.quote?.operation
  const editingRequest = consentOperation
    ? consentOperation === 'edit'
    : view.kind === 'form' && Boolean(view.sourceId)
  const shownId =
    view.kind === 'image' ? view.id : view.kind === 'form' && !consent ? view.sourceId : undefined
  const shown = attachments.find((item) => item.id === shownId)
  const originalId = view.kind === 'image' ? view.comparisonSourceId : undefined
  const original = attachments.find(({ id }) => id === originalId)

  function openForm(sourceId?: string) {
    const choices = sourceId ? editing : creating
    const only = choices.length === 1 ? choices[0] : undefined

    request.discard()
    references.reset(gallery.find(({ id }) => id === sourceId))
    if (only && !form.providerId)
      setForm({
        ...form,
        providerId: only.id,
        model: only.models.length === 1 ? only.models[0] : '',
      })
    setView({ kind: 'form', sourceId })
  }

  async function send() {
    const result = await request.run()

    if (!result) return
    if (result.ok) {
      queryClient.setQueryData(options.queryKey, (current) =>
        current
          ? {
              ...current,
              attachments: [
                result.attachment,
                ...current.attachments.filter(({ id }) => id !== result.attachment.id),
              ],
            }
          : current,
      )
      setForm((current) => ({ ...current, prompt: '' }))
      references.reset()
      setView({
        kind: 'image',
        id: result.attachment.id,
        comparisonSourceId: result.comparisonSourceId,
      })
    } else if (result.reason === 'saved_pending_access') {
      setForm((current) => ({ ...current, prompt: '' }))
      references.reset()
      setView({ kind: 'list' })
    }
    await refresh()
  }

  function stop() {
    request.discard()
    void refresh()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Create or edit images')}
      width={520}
      closeOnBackdrop={false}
      scrollResetKey={consent ? 'consent' : view.kind}
    >
      {catalog.isPending ? (
        <p role="status" className="flex items-center gap-2 px-5 pb-6 text-[13px] text-secondary">
          <BotMotion state="loading" />
          {t('Loading…')}
        </p>
      ) : catalog.isError && !catalog.data ? (
        <ModalBody className="flex flex-wrap items-center justify-between gap-2 pb-5">
          <p role="status">{t('Could not load image creation.')}</p>
          <Button size="sm" variant="secondary" onClick={() => void catalog.refetch()}>
            {t('Retry')}
          </Button>
        </ModalBody>
      ) : view.kind === 'meta' && catalog.data && meta.data ? (
        <ChatImageMetaForm
          teamId={scope.teamId}
          state={meta.data}
          onBack={() => setView({ kind: 'list' })}
          onChanged={refresh}
        />
      ) : view.kind === 'list' || view.kind === 'meta' || !catalog.data ? (
        <ChatImageList
          catalog={catalog.data ?? null}
          canCreate={canCreate}
          direct={offers.length > 0}
          full={full}
          connection={
            catalog.data &&
            meta.data && (
              <ChatImageMetaRow
                teamId={scope.teamId}
                state={meta.data}
                onConnect={() => setView({ kind: 'meta' })}
                onChanged={refresh}
              />
            )
          }
          onOpen={(id) => setView({ kind: 'image', id })}
          onCreate={() => openForm()}
          onClose={onClose}
        />
      ) : view.kind === 'image' || (shownId && !shown) ? (
        <ChatImagePreview
          scope={scope}
          attachment={shown}
          comparisonSourceId={original?.id}
          number={shown ? attachments.indexOf(shown) + 1 : 0}
          canEdit={canEdit}
          full={full}
          onBack={() => setView({ kind: 'list' })}
          onEdit={() => shownId && openForm(shownId)}
          onDeleted={async () => {
            setView({ kind: 'list' })
            await refresh()
          }}
        />
      ) : consent && request.phase === 'running' && window.api.onImageStudioProgress ? (
        <ChatImageProgress
          progress={request.progress}
          preview={request.advancedQuote?.preview}
          editing={editingRequest}
          onCancel={stop}
        />
      ) : consent && request.quote ? (
        <ChatImageDirectConsent
          quote={request.quote}
          prompt={form.prompt}
          editing={editingRequest}
          running={request.phase === 'running'}
          onBack={request.discard}
          onStop={stop}
          onSend={() => void send()}
        />
      ) : consent ? (
        <ChatImageConsent
          provider={providers.find((item) => item.id === form.providerId)}
          form={form}
          editing={editingRequest}
          advanced={request.advancedQuote}
          running={request.phase === 'running'}
          onBack={request.discard}
          onStop={stop}
          onSend={() => void send()}
        />
      ) : (
        <ChatImageForm
          scope={scope}
          providers={providers}
          offers={offers}
          choices={view.sourceId ? editing : creating}
          source={shown}
          gallery={gallery}
          references={references}
          form={form}
          canCreate={!full}
          preparing={request.phase === 'preparing'}
          onChange={setForm}
          onBack={() => {
            references.reset()
            setView(view.sourceId ? { kind: 'image', id: view.sourceId } : { kind: 'list' })
          }}
          onDropSource={() => {
            if (
              view.sourceId &&
              references.items.length === 1 &&
              references.items[0].id === view.sourceId
            )
              references.change([])
            setView({ kind: 'form' })
          }}
          onCancelPrepare={request.discard}
          onReview={(draft) => void request.prepare(draft)}
        />
      )}
    </Modal>
  )
}
