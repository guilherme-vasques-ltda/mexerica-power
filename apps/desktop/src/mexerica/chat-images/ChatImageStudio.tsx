import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { ChatImageConsent } from './ChatImageConsent'
import { CHAT_IMAGE_LIMIT } from './chatImageCopy'
import { ChatImageForm } from './ChatImageForm'
import { ChatImageList } from './ChatImageList'
import { ChatImagePreview } from './ChatImagePreview'
import { chatImageCatalogQuery } from './chatImageQuery'
import { useChatImageRequest } from './useChatImageRequest'

import type { ChatImageScope } from '../../../shared/mexerica/chat-images'
import type { ChatImageFormValue } from './chatImageDraft'

type View = { kind: 'list' } | { kind: 'image'; id: string } | { kind: 'form'; sourceId?: string }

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
  const request = useChatImageRequest(scope)
  const [view, setView] = useState<View>({ kind: 'list' })
  const providers = catalog.data?.providers ?? []
  const attachments = catalog.data?.attachments ?? []
  const [form, setForm] = useState<ChatImageFormValue>({ providerId: '', model: '', prompt: '' })
  const full = attachments.length >= CHAT_IMAGE_LIMIT
  const canCreate = providers.length > 0 && !full
  const refresh = () => queryClient.invalidateQueries({ queryKey: options.queryKey })
  const consent = view.kind === 'form' && (request.phase === 'ready' || request.phase === 'running')
  const shownId =
    view.kind === 'image' ? view.id : view.kind === 'form' && !consent ? view.sourceId : undefined
  const shown = attachments.find((item) => item.id === shownId)

  function openForm(sourceId?: string) {
    const only = providers.length === 1 ? providers[0] : undefined

    request.discard()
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
      setView({ kind: 'image', id: result.attachment.id })
    } else if (result.reason === 'saved_pending_access') {
      setForm((current) => ({ ...current, prompt: '' }))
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
        <p role="status" className="px-5 pb-6 text-[13px] text-secondary">
          {t('Loading…')}
        </p>
      ) : view.kind === 'list' || !catalog.data ? (
        <ChatImageList
          catalog={catalog.data ?? null}
          canCreate={canCreate}
          full={full}
          onOpen={(id) => setView({ kind: 'image', id })}
          onCreate={() => openForm()}
          onClose={onClose}
        />
      ) : view.kind === 'image' || (shownId && !shown) ? (
        <ChatImagePreview
          scope={scope}
          attachment={shown}
          number={shown ? attachments.indexOf(shown) + 1 : 0}
          canEdit={canCreate}
          full={full}
          onBack={() => setView({ kind: 'list' })}
          onEdit={() => shownId && openForm(shownId)}
          onDeleted={async () => {
            setView({ kind: 'list' })
            await refresh()
          }}
        />
      ) : consent ? (
        <ChatImageConsent
          provider={providers.find((item) => item.id === form.providerId)}
          form={form}
          editing={Boolean(view.sourceId)}
          running={request.phase === 'running'}
          onBack={request.discard}
          onStop={stop}
          onSend={() => void send()}
        />
      ) : (
        <ChatImageForm
          scope={scope}
          providers={providers}
          source={shown}
          form={form}
          canCreate={canCreate}
          preparing={request.phase === 'preparing'}
          onChange={setForm}
          onBack={() =>
            setView(view.sourceId ? { kind: 'image', id: view.sourceId } : { kind: 'list' })
          }
          onDropSource={() => setView({ kind: 'form' })}
          onReview={(draft) => void request.prepare(draft)}
        />
      )}
    </Modal>
  )
}
