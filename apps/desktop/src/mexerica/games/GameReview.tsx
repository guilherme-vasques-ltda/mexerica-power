import { Input } from '@base-ui/react/input'
import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'

import { inspectGameAsync } from './diagnostics'

import type { Snapshot } from './gameHistory'

function Check({
  game,
  report,
}: Pick<Snapshot, 'game'> & { report: (messages: string[]) => void }) {
  useEffect(() => {
    const controller = new AbortController()

    void inspectGameAsync(game, controller.signal).then((findings) => {
      if (!controller.signal.aborted)
        report(
          findings.map((f) =>
            [
              t('Level') + ' ' + String(f.level),
              f.idle && t('This level can be won without moving.'),
              f.oneDirection && t('A single direction can win this level.'),
              f.magnet && t('Using the magnet once can win this level.'),
            ]
              .filter(Boolean)
              .join(' · '),
          ),
        )
    })

    return () => controller.abort()
  }, [game, report])

  return null
}

type Props = {
  snapshot: Snapshot
  previous?: string
  result: string
  request?: (text: string) => void
}

export default function GameReview({ snapshot, previous, result, request }: Props) {
  const [command, ask] = useState<'/ajustar' | '/criticar'>()
  const [warnings, report] = useState<string[]>()
  const [note, setNote] = useState('')
  const { game, media } = snapshot
  const attempt = result || snapshot.test
  const payload = JSON.stringify({
    game,
    mediaSlots: Object.keys(media),
    attempt,
    previous,
    simulatedShortcuts: warnings,
  })
  const label = command === '/criticar' ? t('Ask the Bot to review the test') : t('Ask for changes')

  return (
    <>
      <Check game={game} report={report} />
      {attempt && <p role="status">{attempt}</p>}
      {previous && (
        <p className="text-secondary">
          {t('Previous')} · {previous}
        </p>
      )}
      {warnings?.map((message) => (
        <p key={message} role="status">
          {message}
        </p>
      ))}
      {request &&
        (command ? (
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault()
              if (command === '/criticar' || note.trim())
                request([command, note.trim()].filter(Boolean).join(' ') + '\n' + payload)
            }}
          >
            <label className="block">
              {label}
              <Input
                className={fieldClass + ' h-9'}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={1200}
                required={command === '/ajustar'}
              />
            </label>
            <details>
              <summary className="cursor-pointer">
                {t('Details')} · {game.title}
              </summary>
              <pre className="max-h-36 overflow-auto whitespace-pre-wrap break-all">{payload}</pre>
            </details>
            <div className="flex gap-2">
              <Button size="sm" type="submit" disabled={command === '/ajustar' && !note.trim()}>
                {t('Send')}
              </Button>
              <Button size="sm" type="button" variant="ghost" onClick={() => ask(undefined)}>
                {t('Cancel')}
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => ask('/ajustar')}>
              {t('Ask for changes')}
            </Button>
            {(attempt || !!warnings?.length) && (
              <Button size="sm" variant="secondary" onClick={() => ask('/criticar')}>
                {t('Ask the Bot to review the test')}
              </Button>
            )}
          </div>
        ))}
    </>
  )
}
