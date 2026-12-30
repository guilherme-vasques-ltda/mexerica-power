import { FileSearch } from 'lucide-react'
import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { RESEARCH_SERVICE_INFO } from './contract'
import { reviewCorrection } from './correction-contract'
import { useResearchOffer, useResearchState } from './use-research'

import type { DriveChoice } from '../drive/contract'
import type { CorrectionAnswer, CorrectionEvidence, CorrectionRequest } from './correction-contract'

type Props = {
  userId: string
  teamId: string
  document: CorrectionRequest['document']
  agents: DriveChoice[]
  selection: string
}

export function CorrectionCheck({ selection, ...props }: Props) {
  const offer = useResearchOffer(props.userId)
  const [claim, open] = useState('')

  if (!offer?.correctionCheck || !props.agents.length) return null

  return (
    <>
      <Button size="xs" variant="ghost" disabled={!selection} onClick={() => open(selection)}>
        <FileSearch aria-hidden className="size-4 text-link" />
        {t('Check statement')}
      </Button>
      {claim && <CorrectionDialog {...props} claim={claim} close={() => open('')} />}
    </>
  )
}

function Evidence({ reading, claim }: { reading: CorrectionEvidence; claim: string }) {
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(reading.checkedAt))
  const status = {
    supported: t('Supported by the source'),
    contradiction: t('Conflicts with the source'),
    unproven: t('No evidence'),
  }[reading.status]

  const quantity = /\p{N}+(?:[.,]\p{N}+)*/u
  const before = quantity.exec(claim)?.[0]
  const found = quantity.exec(reading.excerpt ?? '')?.[0]

  return (
    <div className="min-w-0 space-y-1">
      <p className="font-medium">{status}</p>
      {reading.excerpt && (
        <blockquote className="break-words border-s border-line-control ps-3 text-secondary">
          {reading.excerpt}
        </blockquote>
      )}
      {reading.status === 'contradiction' && before && found && (
        <p className="text-secondary">
          {t('Different values')} ·{' '}
          <bdi>
            {before} → {found}
          </bdi>
        </p>
      )}
      <p className="text-xs text-tertiary">
        <time dateTime={reading.checkedAt}>{date}</time>
        {' · '}
        {reading.usageUnknown ? t('Usage unknown') : t('Reads counted: {n}', { n: reading.calls })}
      </p>
    </div>
  )
}

function CorrectionDialog({
  userId,
  teamId,
  document,
  agents,
  claim,
  close,
}: Omit<Props, 'selection'> & { claim: string; close: () => void }) {
  const settings = useResearchState(userId, true)
  const service = settings.data?.active
  const [agent, setAgent] = useState('')
  const [source, setSource] = useState('')
  const [correction, setCorrection] = useState('')
  const [attempt] = useState(() => `${Date.now()}-${crypto.randomUUID()}`)
  const [sent, setSent] = useState<CorrectionRequest>()
  const [result, setResult] = useState<CorrectionAnswer>()
  const [copied, setCopied] = useState(false)
  const allowed = agents.filter((one) => service && settings.data?.bots[service].includes(one.id))
  const selected = allowed.some((one) => one.id === agent) ? agent : allowed[0]?.id
  const review = useMutation(
    {
      mutationFn: reviewCorrection,
      networkMode: 'always',
      onSuccess: (answer) => {
        setResult(answer)
        if (answer.state === 'unchanged') {
          setSent((last) => last && { ...last, correction: undefined })
          toast.info(t('Change the meaning before checking again.'))
        }
      },
      onError: (error) =>
        toast.apiError(t('Could not check the source'), error, { fallback: t('Try again.') }),
    },
    queryClient,
  )
  const canReadSecond =
    (result?.state === 'ready' || result?.state === 'unchanged') &&
    result.first?.status === 'contradiction' &&
    !result.second
  const needsPerson =
    result?.state === 'changed' ||
    result?.state === 'interrupted' ||
    result?.state === 'unavailable' ||
    result?.first?.status === 'unproven' ||
    Boolean(result?.second && result.second.status !== 'supported')
  const retry = review.isError || result?.state === 'reading'
  const origin = result?.url
  const shownService = result?.service ?? service

  function send(request: CorrectionRequest) {
    setSent(request)
    review.mutate(request)
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(sent?.correction ?? '')
      setCopied(true)
    } catch (error) {
      toast.apiError(t('Copy failed'), error, { fallback: t('Try again.') })
    }
  }

  return (
    <Modal
      open
      onClose={close}
      title={t('Check statement')}
      closeOnBackdrop={false}
      width={520}
      footer={
        <div className="flex flex-wrap justify-end gap-2 px-5 py-3">
          <Button variant="ghost" onClick={close}>
            {t('Close')}
          </Button>
          {retry && sent ? (
            <Button disabled={review.isPending} onClick={() => send(sent)}>
              {t('Check status')}
            </Button>
          ) : !sent ? (
            <Button
              disabled={!service || !selected || !/^https?:\/\//iu.test(source.trim())}
              onClick={() => {
                if (selected && service)
                  send({
                    teamId,
                    botId: selected,
                    attempt,
                    document,
                    claim,
                    sourceUrl: source.trim(),
                    service,
                  })
              }}
            >
              {t('Read source')}
            </Button>
          ) : canReadSecond ? (
            <Button
              disabled={
                !correction.trim() || Boolean(sent.correction) || correction.trim() === claim
              }
              onClick={() => send({ ...sent, correction: correction.trim() })}
            >
              {t('Check correction')}
            </Button>
          ) : result?.state === 'ready' && result.second?.status === 'supported' ? (
            <Button onClick={() => void copy()}>
              {copied ? t('Copied') : t('Copy correction')}
            </Button>
          ) : null}
        </div>
      }
    >
      <div className="space-y-4 px-5 py-4 text-sm">
        <div>
          <h3 className="font-medium">{t('Original statement')}</h3>
          <p className="break-words text-secondary">{claim}</p>
        </div>
        {!sent ? (
          <>
            {settings.isPending ? (
              <p role="status">{t('Loading…')}</p>
            ) : settings.isError ? (
              <Button variant="secondary" onClick={() => void settings.refetch()}>
                {t('Try again')}
              </Button>
            ) : !allowed.length ? (
              <p>{t('Allow an Agent to use web research in Settings.')}</p>
            ) : (
              <AppSelect
                ariaLabel={t('Agent')}
                value={selected ?? ''}
                onValueChange={setAgent}
                options={allowed.map(({ id, name }) => ({ value: id, label: name }))}
              />
            )}
            <label className="block space-y-1">
              <span>{t('Public source URL')}</span>
              <InputGroup>
                <InputGroupInput
                  value={source}
                  onChange={(event) => setSource(event.target.value)}
                  maxLength={2048}
                  type="url"
                />
              </InputGroup>
            </label>
            {shownService && (
              <p className="text-secondary">
                {t('{service} receives the URL only. Your account may be charged.', {
                  service: RESEARCH_SERVICE_INFO[shownService].name,
                })}
              </p>
            )}
          </>
        ) : (
          <div className="min-w-0 break-all text-secondary">
            {origin ? (
              <a
                href={origin}
                target="_blank"
                rel="noreferrer"
                className="text-link hover:underline"
              >
                {origin}
              </a>
            ) : (
              sent.sourceUrl
            )}
            {shownService && <> · {RESEARCH_SERVICE_INFO[shownService].name}</>}
          </div>
        )}
        {result?.first && <Evidence reading={result.first} claim={claim} />}
        {(canReadSecond || sent?.correction) && (
          <label className="block space-y-1">
            <span>{t('Correction')}</span>
            <InputGroup>
              <InputGroupInput
                value={correction}
                onChange={(event) => setCorrection(event.target.value)}
                maxLength={1_000}
                readOnly={Boolean(sent?.correction)}
              />
            </InputGroup>
          </label>
        )}
        {result?.second && <Evidence reading={result.second} claim={correction} />}
        {(review.isPending || result?.state === 'reading') && (
          <p role="status">{t('Reading source…')}</p>
        )}
        {needsPerson && (
          <p role="status" className="text-secondary">
            {t('Review the statement yourself before using it.')}
          </p>
        )}
        {needsPerson && (!result?.first || (sent?.correction && !result.second)) && (
          <p>{t('No evidence')}</p>
        )}
        {result?.state === 'interrupted' && <p>{t('Usage unknown')}</p>}
      </div>
    </Modal>
  )
}
