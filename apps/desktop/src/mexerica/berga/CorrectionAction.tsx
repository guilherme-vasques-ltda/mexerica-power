// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation, useQuery } from '@tanstack/react-query'
import { Forward } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { request } from './client'
import { useBergaCapability } from './queries'

import type { Message, Tab } from '../../components/agent/panel/model'

const MAX = 600
type Destination = {
  available: true
  originSessionId: string
  title: string
  closed: boolean
  previous: { id: string; excerpt: string }[]
}
type OpenLink = (href: string, beside?: boolean) => boolean

export function useBergaCorrection(teamId: string | undefined, tab: Tab, openLink?: OpenLink) {
  const user = useCurrentUser()
  const team = teamId ?? ''
  const eligible =
    !tab.foreign &&
    !tab.readOnly &&
    !tab.archived &&
    !tab.slackThread &&
    Boolean(tab.credentialSource?.sessionId && !tab.botTopicOf && user?.id)
  const enabled = useBergaCapability(eligible ? teamId : undefined, 'corrections')
  const key = queryKeys.bergaCorrection(team, user?.id ?? '', tab.sessionId)
  const destination = useQuery(
    {
      queryKey: key,
      queryFn: () =>
        request(team, { kind: 'correctionDestination', sessionId: tab.sessionId }) as Promise<
          Destination | { available: false }
        >,
      enabled,
    },
    queryClient,
  )

  return (message: Message) => {
    const target = destination.data
    const metadata = message.metadata

    if (
      !enabled ||
      destination.isError ||
      !target?.available ||
      metadata?.source !== 'nuphos' ||
      metadata.sender.id !== user?.id ||
      metadata.sender.type !== 'user' ||
      metadata.sender.onBehalfOf ||
      metadata.unattested ||
      message.turnKind ||
      message.turnOrigin
    )
      return undefined
    const words = message.parts
      .flatMap((part) => (part.type === 'text' ? [part.text] : []))
      .filter(Boolean)

    if (!words.length) return undefined

    return (
      <CorrectionAction
        team={team}
        sessionId={tab.sessionId}
        messageId={message.id}
        words={words}
        target={target}
        openLink={openLink}
        onChange={() => queryClient.invalidateQueries({ queryKey: key })}
      />
    )
  }
}

function CorrectionAction({
  team,
  sessionId,
  messageId,
  words,
  target,
  onChange,
  openLink,
}: {
  team: string
  sessionId: string
  messageId: string
  words: string[]
  target: Destination
  onChange: () => Promise<unknown>
  openLink?: OpenLink
}) {
  const [open, setOpen] = useState(false)
  const [excerpt, setExcerpt] = useState('')
  const [replaces, setReplaces] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const save = useMutation(
    {
      mutationFn: () =>
        request(team, {
          kind: 'confirmCorrection',
          sessionId,
          messageId,
          originSessionId: target.originSessionId,
          excerpt: excerpt.trim(),
          ...(replaces ? { replaces } : {}),
        }),
      onSuccess: () => {
        setConfirmed(true)
        void onChange()
      },
      onError: (error) =>
        toast.apiError(t('Could not notify Berga.'), error, {
          fallback: t('Check your connection and try again.'),
        }),
    },
    queryClient,
  )
  const selected = excerpt.trim()
  const canShare = Boolean(
    selected && selected.length <= MAX && words.some((part) => part.includes(selected)),
  )
  const title = t('Notify Berga')

  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        title={title}
        aria-label={title}
        onClick={() => {
          const selectedText = window.getSelection()?.toString().trim() || ''

          setExcerpt(
            selectedText &&
              words.some((part) => part.includes(selectedText)) &&
              selectedText.length <= MAX
              ? selectedText
              : words.length === 1 && words[0]!.length <= MAX
                ? words[0]!
                : '',
          )
          setReplaces('')
          setConfirmed(false)
          setOpen(true)
        }}
      >
        <Forward size={14} className="text-status-attention" aria-hidden />
      </Button>
      <Modal
        open={open}
        title={title}
        description={t('Only this excerpt goes to your private conversation with Berga.')}
        onClose={save.isPending ? undefined : () => setOpen(false)}
        closeOnBackdrop={false}
        footer={
          <div className="flex flex-wrap justify-end gap-2 p-4">
            <Button variant="secondary" disabled={save.isPending} onClick={() => setOpen(false)}>
              {confirmed ? t('Done') : t('Cancel')}
            </Button>
            {confirmed ? (
              target.closed &&
              openLink && (
                <Button
                  onClick={() => {
                    if (
                      openLink(
                        `https://nuphos.ai/teams/${encodeURIComponent(team)}/agent/${encodeURIComponent(target.originSessionId)}`,
                      )
                    )
                      setOpen(false)
                  }}
                >
                  {t('Open conversation')}
                </Button>
              )
            ) : (
              <Button disabled={save.isPending || !canShare} onClick={() => save.mutate()}>
                {title}
              </Button>
            )}
          </div>
        }
      >
        <div className="space-y-3 p-4">
          <p className="text-sm font-medium text-main break-words">{target.title}</p>
          {confirmed ? (
            <p className="text-sm text-secondary">
              {target.closed
                ? t('Correction saved. Open the conversation to ask for a review.')
                : t('Correction saved for Berga.')}
            </p>
          ) : (
            <>
              <label className="block space-y-2 text-sm text-secondary">
                <span>{t('Use the exact words from your message.')}</span>
                <textarea
                  dir="auto"
                  className={`${fieldClass} block min-h-24 resize-y py-2 text-start`}
                  value={excerpt}
                  maxLength={MAX}
                  onChange={(event) => setExcerpt(event.target.value)}
                />
              </label>
              {target.previous.length > 0 && (
                <AppSelect
                  ariaLabel={t('Replace a previous correction')}
                  value={replaces}
                  onValueChange={setReplaces}
                  options={[
                    { label: t('New correction'), value: '' },
                    ...target.previous.map(({ id, excerpt }) => ({ label: excerpt, value: id })),
                  ]}
                />
              )}
            </>
          )}
        </div>
      </Modal>
    </>
  )
}
