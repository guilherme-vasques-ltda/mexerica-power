// Before a test: who answers, what is asked, what it uses and what is sent. Nothing is sent before
// the button.
import { useState } from 'react'

import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { TRIAL_ANSWERS, TRIAL_REQUESTS } from '../../../shared/mexerica/skill-trial.ts'

import type { TrialOffer } from '../../../shared/mexerica/skill-trial.ts'
import type { AgentProvider } from '../../types/runtime'
import type { ReactNode } from 'react'

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[112px_minmax(0,1fr)] gap-x-3">
      <div className="text-[12.5px] leading-5 text-tertiary">{label}</div>
      <div className="text-[13px] leading-5 text-main">{children}</div>
    </div>
  )
}

export function StartDialog({
  skill,
  offer: { ais, otherFiles, item },
  pending,
  onStart,
  onClose,
}: {
  skill: string
  offer: TrialOffer
  pending: boolean
  onStart: (id: string, runtimeId: string, requests: string[]) => void
  onClose: () => void
}) {
  // One id for this dialog: a second click never runs a second test.
  const [id] = useState(() => crypto.randomUUID())
  const [chosen, setChosen] = useState(ais[0]?.runtimeId ?? '')
  const [requests, setRequests] = useState(() =>
    Array.from({ length: TRIAL_REQUESTS }, (_, index) => item?.cases[index]?.prompt ?? ''),
  )
  const ai = ais.find(({ runtimeId }) => runtimeId === chosen)
  const ready = ai && requests.every((request) => request.trim())
  const count = { requests: String(TRIAL_REQUESTS), answers: String(TRIAL_ANSWERS) }

  return (
    <Modal
      open
      title={t('Does it really help?')}
      description={t('Test the skill {name}: the same requests, with it and without it.', {
        name: skill,
      })}
      width={560}
      closeOnBackdrop={false}
      onClose={onClose}
      footer={
        <ModalFooter status={t('Nothing was sent yet.')}>
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            {t('Not now')}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!ready || pending}
            focusableWhenDisabled={pending}
            onClick={() =>
              ai &&
              onStart(
                id,
                ai.runtimeId,
                requests.map((request) => request.trim()),
              )
            }
          >
            {t('Test')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="space-y-4 pt-1">
        {ai ? (
          <>
            <Row label={t('Who answers')}>
              <AppSelect
                value={chosen}
                onValueChange={setChosen}
                ariaLabel={t('Who answers')}
                size="sm"
                triggerClassName="w-full"
                options={ais.map(({ runtimeId, label, provider }) => ({
                  value: runtimeId,
                  label: (
                    <span className="flex min-w-0 items-center gap-2">
                      <AgentProviderIcon
                        provider={provider as AgentProvider}
                        className="h-4 w-4 shrink-0"
                      />
                      <span className="truncate">{label}</span>
                    </span>
                  ),
                }))}
              />
            </Row>
            <Row label={t('The test')}>
              {t(
                'Write {requests} requests you would really make. Each one is answered with the skill and without it: {answers} answers.',
                count,
              )}
              <ol className="mt-2 space-y-1.5">
                {requests.map((request, index) => (
                  <li key={index} className="flex items-center gap-2">
                    <span className="w-3 shrink-0 tabular-nums text-tertiary">{index + 1}</span>
                    <input
                      className={`${fieldClass} h-8`}
                      dir="auto"
                      value={request}
                      maxLength={2000}
                      aria-label={t('Request {n}', { n: String(index + 1) })}
                      onChange={({ target }) =>
                        setRequests((now) =>
                          now.map((one, at) => (at === index ? target.value : one)),
                        )
                      }
                    />
                  </li>
                ))}
              </ol>
            </Row>
            <Row label={t('What it uses')}>
              {t(
                '{answers} answers from your account in this AI. At the end, we show how much of the limit was used, if the AI says it.',
                count,
              )}
            </Row>
            <Row label={t('What is sent')}>
              {t('Only the text of the skill and the requests above, to this AI.')}
              {otherFiles > 0 && ` ${t('The test does not use its programs and other files.')}`}
            </Row>
          </>
        ) : (
          <p className="text-secondary">
            {t(
              'No AI of yours can answer a test now. It works with Claude Code, Pi and the built-in AI, connected on your computer.',
            )}
          </p>
        )}
      </ModalBody>
    </Modal>
  )
}
