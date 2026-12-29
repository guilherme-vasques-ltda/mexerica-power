import { useQuery } from '@tanstack/react-query'
import { useLayoutEffect, useRef, useState } from 'react'

import { openInApp } from '../../app/workspace/openInApp'
import { ArtifactFrame } from '../../components/agent/artifacts/ArtifactFrame'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'
import { queryClient } from '../../lib/query/client'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'
import { useStorageCapabilities } from '../files/use-bot-files'
import { preparePageChat } from '../pages/preparePageChat'

import { availableProposals, proposalPair, proposalsQuery } from './proposals'

import type { ProposalOrigin, ProposalPair } from './proposals'

export function PageProposals({ output, ...origin }: ProposalOrigin & { output: unknown }) {
  const pair = proposalPair(output)
  const userId = useCurrentUser()?.id
  const { botStorage } = useStorageCapabilities()

  if (!pair || !userId || !botStorage) return null

  return (
    <Compare
      key={JSON.stringify([userId, origin.teamId, origin.botId, origin.artifactId, pair])}
      origin={origin}
      pair={pair}
      userId={userId}
    />
  )
}

function Compare({
  origin,
  pair,
  userId,
}: {
  origin: ProposalOrigin
  pair: ProposalPair
  userId: string
}) {
  const [open, setOpen] = useState(false)
  const active = useRef(false)
  const busy = useRef(false)
  const [preparing, setPreparing] = useState(false)
  const [view, setView] = useState<0 | 1>(0)
  const [selected, setSelected] = useState<0 | 1 | null>(null)
  const [note, setNote] = useState('')
  const options = proposalsQuery(origin, userId, pair)
  const query = useQuery({ ...options, enabled: open }, queryClient)
  const labels = [t('Option A'), t('Option B')] as const
  const close = () => {
    active.current = false
    setOpen(false)
  }

  useLayoutEffect(
    () => () => {
      active.current = false
    },
    [],
  )

  const prepare = async () => {
    if (busy.current || !active.current || (selected === null && !note.trim())) return
    busy.current = true
    setPreparing(true)
    const preferred = selected === null ? 'Neither' : selected === 0 ? 'A' : 'B'
    const { teamId } = origin
    const a = pair[0].version
    const b = pair[1].version

    try {
      const pages = await options.queryFn()

      if (
        !pages ||
        !(await preparePageChat(
          origin,
          origin.title,
          pages[0]!,
          (chatId) =>
            openInApp(
              pageLocationForNavigation(
                emptyNavigation({ kind: 'team', teamId }, 'team.agent', { agentSessionId: chatId }),
              ).href,
            ),
          userId,
          {
            text:
              t(
                'Compare the attached page versions. The first file is A (version {a}) and the second is B (version {b}).',
                {
                  a: String(a),
                  b: String(b),
                },
              ) +
              '\n\n' +
              (preferred === 'Neither'
                ? t('Neither option works. Please make another proposal.')
                : t('Please use option {letter} as the starting point.', { letter: preferred })) +
              (note.trim() ? '\n\n' + note.trim() : ''),
            otherPage: { name: 'option-b-v' + String(b), bytes: pages[1]! },
            current: () => active.current,
            verify: async () => Boolean(await availableProposals(origin, pair)),
          },
        ))
      ) {
        if (active.current) toast.error(t('Preview unavailable'), t('Try again.'))

        return
      }
      setNote('')
      setSelected(null)
      close()
    } catch (error) {
      if (active.current)
        toast.apiError(t('Could not prepare the draft'), error, { fallback: t('Try again.') })
    } finally {
      busy.current = false
      setPreparing(false)
    }
  }

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => {
          active.current = true
          setView(0)
          setOpen(true)
        }}
      >
        {t('Compare proposals')}
      </Button>
      <Modal
        open={open}
        onClose={preparing ? undefined : close}
        closeOnBackdrop={false}
        width={780}
        title={t('Compare proposals')}
        description={origin.title}
        footer={
          query.data && (
            <ModalFooter>
              <Button
                size="sm"
                disabled={preparing || (selected === null && !note.trim())}
                onClick={() => void prepare()}
              >
                {preparing ? t('Loading…') : t('Prepare private reply')}
              </Button>
            </ModalFooter>
          )
        }
      >
        <ModalBody className="space-y-3 pt-3">
          {query.isError || query.data === null ? (
            <div role="status" className="flex flex-wrap items-center gap-2">
              <span>{t('Preview unavailable')}</span>
              <Button size="xs" variant="secondary" onClick={() => void query.refetch()}>
                {t('Try again')}
              </Button>
            </div>
          ) : !query.data ? (
            <div role="status">{t('Loading…')}</div>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {labels.map((label, index) => (
                  <Button
                    key={label}
                    size="sm"
                    variant={view === index ? 'secondary' : 'ghost'}
                    aria-pressed={view === index}
                    onClick={() => setView(index === 0 ? 0 : 1)}
                  >
                    {label} · {t('Version {version}', { version: String(pair[index]!.version) })}
                  </Button>
                ))}
              </div>
              <ArtifactFrame
                key={pair[view].fileId}
                html={new TextDecoder().decode(query.data[view]!)}
                title={labels[view]}
                onEscape={preparing ? undefined : close}
                className="h-[min(38dvh,420px)] w-full rounded-md"
              />
              <div className="flex flex-wrap items-center gap-2">
                <span role="status">
                  {selected === null
                    ? t('Neither option selected')
                    : t('Selected: {option}', { option: labels[selected] })}
                </span>
                <Button
                  variant="secondary"
                  size="xs"
                  disabled={preparing}
                  onClick={() => setSelected(view)}
                >
                  {t('Choose {option}', { option: labels[view] })}
                </Button>
                {selected !== null && (
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={preparing}
                    onClick={() => setSelected(null)}
                  >
                    {t('Clear selection')}
                  </Button>
                )}
              </div>
              <InputGroup className="w-full rounded-lg border border-line-control bg-surface-sheet">
                <InputGroupInput
                  render={<textarea rows={2} />}
                  className="block w-full resize-y px-3 py-2 text-[13px] leading-5 text-main placeholder:text-tertiary"
                  aria-label={t('What should change?')}
                  placeholder={t('What should change?')}
                  value={note}
                  disabled={preparing}
                  onChange={(event) => setNote(event.target.value)}
                />
              </InputGroup>
            </>
          )}
        </ModalBody>
      </Modal>
    </>
  )
}
