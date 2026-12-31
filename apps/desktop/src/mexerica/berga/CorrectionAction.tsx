// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation } from '@tanstack/react-query'
import { Forward } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { request } from './client'

const MAX = 600

export type CorrectionDestination = {
  available: true
  originSessionId: string
  title: string
  closed: boolean
  previous: { id: string; excerpt: string }[]
}
export type CorrectionOpenLink = (href: string, beside?: boolean) => boolean

export function CorrectionAction({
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
  target: CorrectionDestination
  onChange: () => Promise<unknown>
  openLink?: CorrectionOpenLink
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
