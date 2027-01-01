// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Bookmark, X } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { MAX_SAVED, NAME_MAX } from '../../../../shared/mexerica/skyberga-saved/types.ts'
import { sky } from '../copy.ts'

import { nameWrong, whyNot, whyStopped } from './saved-copy.ts'
import { SavedOutcome, SavedSteps } from './SavedSteps'
import { controlName, lineOf } from './step-line.ts'

import type { ReactNode } from 'react'
import type { SavedCard as Card } from '../../../../shared/mexerica/skyberga-saved/types.ts'
import type { SendSaved } from './useSaved.ts'

type Of<K extends Card['kind']> = Extract<Card, { kind: K }>
type Props = {
  card: Card
  send: SendSaved
  /** Opens Settings at this request. */
  onEdit: () => void
}

const Title = ({ children }: { children: ReactNode }) => (
  <p className="break-words pe-6 font-semibold">{children}</p>
)
const Line = ({ children }: { children: ReactNode }) => (
  <p className="mt-1 break-words text-secondary">{children}</p>
)
const Actions = ({ children }: { children: ReactNode }) => (
  <div className="mt-3 flex justify-end gap-2">{children}</div>
)

function AskName({ card, send }: { card: Of<'name'>; send: SendSaved }) {
  const [name, setName] = useState('')
  const ready = name.trim().length > 0

  return (
    <>
      <Title>
        {card.problem ? nameWrong(card.problem, card.said) : sky('What do you want to call it?')}
      </Title>
      <Line>
        {sky(
          card.problem
            ? 'Choose another name for this request.'
            : 'Say or write this name to do it again.',
        )}
      </Line>
      <form
        className="mt-3 flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (!ready) return
          setName('')
          void send({ type: 'name', name })
        }}
      >
        <input
          aria-label={sky('Name of the request')}
          placeholder={sky('Name of the request')}
          maxLength={NAME_MAX}
          value={name}
          onChange={(event) => setName(event.target.value)}
          className={`${fieldClass} h-8`}
        />
        <Button type="submit" size="sm" disabled={!ready}>
          {sky('Save')}
        </Button>
      </form>
    </>
  )
}

function Stopped({ card, send, onEdit }: Props & { card: Of<'stopped'> }) {
  const { request, at, reason } = card
  // What may have worked, or was for the person to do, is never done again.
  const next = reason === 'unsure' || reason === 'yours' ? at + 1 : at

  return (
    <>
      <SavedOutcome
        steps={request.steps}
        at={at}
        why={whyStopped(reason)}
        left={sky('It was not done.')}
        unsure={reason === 'unsure'}
      />
      <Actions>
        <Button size="xs" variant="secondary" onClick={onEdit}>
          {sky('Edit request')}
        </Button>
        {next < request.steps.length && (
          <Button size="xs" onClick={() => void send({ type: 'run', id: request.id, from: next })}>
            {sky('Continue from here')}
          </Button>
        )}
      </Actions>
    </>
  )
}

function Content(props: Props) {
  const { card, send, onEdit } = props

  switch (card.kind) {
    case 'saved':
      return (
        <>
          <Title>{sky('I saved it as “{name}”', { name: card.request.name })}</Title>
          <SavedSteps steps={card.request.steps} />
          <p className="mt-2 text-[12px] text-secondary">
            {sky('To do it again, say or write “{name}”.', { name: card.request.name })}
          </p>
          <Actions>
            <Button size="xs" variant="secondary" onClick={onEdit}>
              {sky('Edit request')}
            </Button>
          </Actions>
        </>
      )
    case 'taken':
      return (
        <>
          <Title>{sky('There is already a request “{name}”', { name: card.existing.name })}</Title>
          <Line>{sky('Today: {steps}.', { steps: lineOf(card.existing.steps) })}</Line>
          <Line>{sky('Change it to: {steps}?', { steps: lineOf(card.steps) })}</Line>
          <Actions>
            <Button size="xs" variant="secondary" onClick={() => void send({ type: 'close' })}>
              {sky('Keep as it is')}
            </Button>
            <Button size="xs" onClick={() => void send({ type: 'replace' })}>
              {sky('Change steps')}
            </Button>
          </Actions>
        </>
      )
    case 'name':
      return <AskName card={card} send={send} />
    case 'refused':
      return (
        <>
          <Title>{sky('I cannot save this request')}</Title>
          <Line>{whyNot(card.why)}</Line>
        </>
      )
    case 'unclear':
      return (
        <>
          <Title>{sky('I did not understand “{part}”', { part: card.part })}</Title>
          <Line>{sky('Say each step like “open Mail”.')}</Line>
        </>
      )
    case 'removed':
      return (
        <>
          <Title>{sky('I deleted “{name}”', { name: card.request.name })}</Title>
          <Actions>
            <Button
              size="xs"
              variant="secondary"
              onClick={() => void send({ type: 'restore', id: card.request.id })}
            >
              {sky('Undo')}
            </Button>
          </Actions>
        </>
      )
    case 'missing':
      return <Title>{sky('There is no saved request “{name}”', { name: card.name })}</Title>
    case 'stopped':
      return <Stopped {...props} card={card} />
    case 'renamed': {
      const was = card.request.steps[card.at]

      return (
        <>
          <Line>
            {sky('“{was}” is now called “{now}”. Do you want to save the new name?', {
              was: was ? controlName(was) : '',
              now: controlName(card.step),
            })}
          </Line>
          <Actions>
            <Button size="xs" variant="secondary" onClick={() => void send({ type: 'update' })}>
              {sky('Update request')}
            </Button>
          </Actions>
        </>
      )
    }
    case 'busy':
      return (
        <>
          <Title>{sky('I am still doing something else')}</Title>
          <Line>{sky('Ask again when it ends.')}</Line>
        </>
      )
    case 'full':
      return (
        <Title>
          {sky('You already have {max} saved requests. Delete one to save another.', {
            max: MAX_SAVED,
          })}
        </Title>
      )
    case 'vault':
      return <Title>{sky('This Mac has no safe place to keep it, so I did not save it.')}</Title>
  }
}

/** What the last sentence or button about saved requests came to, under the bar. */
export function SavedCard(props: Props) {
  const { card, send } = props

  return (
    <section
      data-saved-card={card.kind}
      className="relative w-full max-w-[444px] rounded-xl bg-surface p-3 text-[13px] leading-[19px] text-main"
    >
      <div role={card.kind === 'name' ? undefined : 'status'}>
        <Content
          key={card.kind === 'name' ? `${card.problem ?? ''}/${card.said}` : card.kind}
          {...props}
        />
      </div>
      {card.kind !== 'taken' && (
        <button
          type="button"
          aria-label={sky('Close')}
          onClick={() => void send({ type: 'close' })}
          className="absolute end-3 top-3 rounded-md p-0.5 text-secondary hover:text-main"
        >
          <X aria-hidden size={14} />
        </button>
      )}
    </section>
  )
}

export function SaveButton({ send }: { send: SendSaved }) {
  return (
    <Button
      data-save-request
      size="xs"
      variant="secondary"
      onClick={() => void send({ type: 'askName' })}
    >
      <Bookmark aria-hidden size={12} />
      {sky('Save request')}
    </Button>
  )
}
