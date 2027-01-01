// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'
import { Square } from 'lucide-react'
import { watchControls } from '../../../../../packages/skyberga/src/watch-settings-copy.ts'
import { watchCopy } from '../../../../../packages/skyberga/src/watch-copy.ts'
import { watchActive } from '../../../../../packages/skyberga/src/watch.ts'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { sky, skyLanguage } from './copy.ts'
import type { WatchFrame, WatchRequest } from '../../../../../packages/skyberga/src/watch.ts'

type Props = { frame: WatchFrame; background: boolean; send: (request: WatchRequest) => void }
const TIMERS = ['15', '30', '60']

export function WatchStop({ stop, status }: { stop: () => void; status?: string }) {
  return (
    <Button
      size={status ? 'sm' : 'icon-sm'}
      variant="secondary"
      data-watch-stop
      aria-label={status ? `${sky('Stop')}: ${status}` : sky('Stop')}
      title={sky('Stop')}
      onClick={stop}
    >
      <Square aria-hidden size={13} />
      {status && <span aria-hidden>{status}</span>}
    </Button>
  )
}

export function WatchCard({ frame, background, send }: Props) {
  const language = skyLanguage()
  const words = { ...watchCopy(language), ...watchControls(language) }
  const running = watchActive(frame.phase)
  const [window, setWindow] = useState('')
  const [timer, setTimer] = useState('60')
  const choices = frame.choices ?? []
  const selected = choices.some(({ id }) => String(id) === window)
    ? window
    : String(frame.selected ?? '')
  const expires =
    frame.until && new Intl.DateTimeFormat(language, { timeStyle: 'short' }).format(frame.until)
  const minutes = new Intl.NumberFormat(language, {
    style: 'unit',
    unit: 'minute',
    unitDisplay: 'short',
  })

  return (
    <section
      aria-label={words[frame.phase]}
      className="mx-3 space-y-2 border-t border-line-control py-2.5 text-[13px]"
    >
      <p role="status" className="font-semibold text-main">
        {words[frame.phase]}
      </p>
      <p dir="auto" className="break-words text-secondary">
        {frame.condition}
      </p>
      {frame.phase === 'choose' ? (
        <>
          <AppSelect
            ariaLabel={words.choose}
            placeholder={words.choose}
            value={selected}
            onValueChange={setWindow}
            options={choices.map(({ id, app, title }) => ({
              value: String(id),
              label: (
                <span dir="auto">
                  {app} — {title}
                </span>
              ),
              description: `${id + 1} / ${choices.length}`,
            }))}
          />
          <AppSelect
            ariaLabel={words.duration}
            value={timer}
            onValueChange={setTimer}
            options={TIMERS.map((value) => ({ value, label: minutes.format(Number(value)) }))}
          />
          <p className="text-[12px] text-secondary">{frame.ai ? words.share : words.local}</p>
          {!background && <p className="text-[12px] text-secondary">{words.mode}</p>}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="secondary" onClick={() => send({ type: 'watchStop' })}>
              {sky('Cancel')}
            </Button>
            <Button
              size="sm"
              disabled={!background || selected === '' || !choices.length}
              onClick={() =>
                send({
                  type: 'watchStart',
                  id: Number(selected),
                  minutes: Number(timer) as 15 | 30 | 60,
                })
              }
            >
              {words.start}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p dir="auto" className="break-words text-[12px] text-secondary">
            {frame.app}
            {frame.title && ` · ${frame.title}`}
            {running && expires && ` · ${words.until} ${expires}`}
          </p>
          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              variant="secondary"
              data-watch-stop={running || undefined}
              onClick={() => send(running ? { type: 'watchStop' } : { type: 'watchAgain' })}
            >
              {running ? sky('Stop') : sky('Try again')}
            </Button>
            {frame.phase === 'sleep' && (
              <Button
                size="sm"
                disabled={!background}
                data-watch-resume
                onClick={() => send({ type: 'watchResume' })}
              >
                {sky('Resume')}
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  )
}
