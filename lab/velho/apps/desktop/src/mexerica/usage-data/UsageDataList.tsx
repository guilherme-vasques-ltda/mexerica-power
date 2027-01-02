import { useEffect, useState } from 'react'

import { USAGE_EVENTS, USAGE_WITH_EVERY_EVENT } from '../../../shared/mexerica/usage-data'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { alongWords, eventWords } from './words'

import type { UsageEventName } from '../../../shared/mexerica/usage-data'
import type { ReactNode } from 'react'

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-5">
      <h3 className="text-[13px] font-semibold text-primary">{title}</h3>
      {children}
    </section>
  )
}

const inWords = new Intl.ListFormat(locale, { type: 'unit' })

type Said = { says: string; values?: Record<string, string> }

function Codes({ children }: { children: string }) {
  return (
    <p dir="ltr" className="text-start font-mono text-[12px] break-words text-tertiary">
      {children}
    </p>
  )
}

/** Drawn from the list the sender itself obeys (shared/mexerica/usage-data.ts). */
export function UsageDataList({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [host, setHost] = useState('')
  const [codes, setCodes] = useState(false)
  const events = eventWords()
  const along = alongWords()

  useEffect(() => {
    if (!open) return
    window.api
      .usageDataState()
      .then((state) => setHost(state.host))
      .catch(() => {})
  }, [open])

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('Everything that is sent')}
      width={560}
      focusFirstControl={false}
      footer={
        <ModalFooter>
          <Button variant="ghost" onClick={onClose}>
            {t('Close')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="leading-5">
        <p className="text-secondary">
          {t(
            'The app uses this same list to decide what to send. What is not here is not sent as usage data.',
          )}
        </p>

        <Button
          variant="ghost"
          size="sm"
          className="-ms-2.5 mt-1 text-action-primary"
          aria-pressed={codes}
          onClick={() => setCodes(!codes)}
        >
          {codes ? t('Hide technical names') : t('See technical names')}
        </Button>

        <Part title={t('What happens in the app')}>
          <ul className="mt-2 space-y-3">
            {(Object.keys(USAGE_EVENTS) as UsageEventName[]).map((name) => (
              <li key={name}>
                <p className="font-medium text-primary">{events[name].says}</p>
                {codes && <Codes>{name}</Codes>}
                {Object.entries(USAGE_EVENTS[name]).map(([key, field]) => {
                  const { says, values } = (events[name].fields as Record<string, Said>)[key]
                  const sent = 'values' in field ? [...field.values, 'other'] : []

                  return (
                    <div key={key} className="text-secondary">
                      <p>
                        {values
                          ? `${says}: ${inWords.format(new Set(sent.map((code) => values[code])))}`
                          : says}
                      </p>
                      {codes && <Codes>{[key, sent.join(', ')].filter(Boolean).join(': ')}</Codes>}
                    </div>
                  )
                })}
              </li>
            ))}
          </ul>
        </Part>

        <Part title={t('Along with each item')}>
          <ul className="mt-2 list-disc space-y-1 ps-5 text-secondary">
            {USAGE_WITH_EVERY_EVENT.map((name) => (
              <li key={name}>
                {along[name]}
                {codes && <Codes>{name}</Codes>}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-secondary">
            {t(
              'The random number shows that items came from the same opening of the app. It is not sent with your account, and the next opening gets another.',
            )}
          </p>
        </Part>

        <Part title={t('Never sent as usage data')}>
          <p className="mt-2 text-secondary">
            {t(
              'Conversations, anything you write, names, e-mail, account, team, files, folders, page addresses and the text of errors.',
            )}
          </p>
        </Part>

        <Part title={t('Who receives it')}>
          {host && (
            <p dir="ltr" className="mt-2 text-start text-primary">
              {host}
            </p>
          )}
          <p className="mt-1 text-secondary">
            {t(
              'Like any site, the server that receives it sees the internet address (IP) of your connection. The app asks it not to keep that address or use it to find your location.',
            )}
          </p>
          <p className="mt-1 text-secondary">
            {t(
              'The server also saves the exact time each group of items arrives, with minutes and seconds.',
            )}
          </p>
        </Part>
      </ModalBody>
    </Modal>
  )
}
