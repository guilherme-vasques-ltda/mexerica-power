import { Gamepad2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { farol, games } from './examples'
import { gameHistory, StaleGame } from './gameHistory'
import { mediaSlots, readGameFile } from './media'
import { saveGame } from './player'
import { revise } from './project'
import Workspace from './GameWorkspace'

import type { History, Snapshot } from './gameHistory'
import type { Proposal } from './project'

type Props = {
  scope: string
  bot: string
  teamId: string
  proposal?: Proposal
  send: (text: string) => void
  close: () => void
}

export default function GameStudio(props: Props) {
  const [initial, setInitial] = useState<History | null>()
  const [retry, reload] = useState(0)

  useEffect(() => {
    let active = true

    void gameHistory(props.scope).then(
      (value) => {
        if (active) setInitial(value)
      },
      () => {
        if (active) setInitial(null)
      },
    )

    return () => {
      active = false
    }
  }, [props.scope, retry])

  return (
    <aside
      aria-label={t('Game studio')}
      className="absolute inset-0 z-10 flex min-h-0 flex-col gap-3 bg-surface-panel p-4 text-[13px] text-main @[820px]/channel:static @[820px]/channel:w-[52%] @[820px]/channel:max-w-[680px] @[820px]/channel:shrink-0"
    >
      <div className="flex items-center gap-2">
        <Gamepad2 size={18} />
        <h2 className="grow text-[15px] font-semibold">{t('Game studio')}</h2>
        <IconButton icon={<X />} label={t('Close')} onClick={props.close} />
      </div>
      {initial ? (
        <Editor {...props} initial={initial} />
      ) : initial === null ? (
        <div>
          {t('Invalid game project')}{' '}
          <Button size="sm" onClick={() => reload(retry + 1)}>
            {t('Retry')}
          </Button>
        </div>
      ) : (
        t('Loading…')
      )}
    </aside>
  )
}
function proposed(current?: Snapshot, proposal?: Proposal) {
  if (!proposal) return
  const game = revise(current?.game, proposal)

  if (!game) return null
  const preserve = current && (!('version' in proposal) || game.title === current.game.title)

  return { game, media: preserve ? current.media : {} }
}

function Editor({
  scope,
  bot,
  teamId,
  send,
  close,
  initial,
  proposal,
}: Props & { initial: History }) {
  const scroller = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [history, setHistory] = useState(initial)
  const [busy, setBusy] = useState(false)
  const current = history.entries.at(-1)
  const [pending, review] = useState<Snapshot | null | undefined>(() => proposed(current, proposal))
  const [test, setTest] = useState<number>()
  const [result, report] = useState('')
  const [epoch, tick] = useState(0)
  const [last, keep] = useState('')
  const snapshot = pending ?? current
  const previous = pending ? current : history.entries.at(-2)
  const replacing =
    pending && mediaSlots.some((k) => current?.media[k] && current.media[k] !== pending.media[k])
  const adding =
    pending && mediaSlots.some((k) => pending.media[k] && current?.media[k] !== pending.media[k])

  function choose(next?: Snapshot) {
    scroller.current?.scrollTo(0, 0)
    if (!pending && result) keep(result)
    review(next)
    setTest(undefined)
    report('')
    tick((x) => x + 1)
  }
  async function commit(apply = false) {
    const entries = history.entries.slice(0, -1)

    if (apply && pending) {
      if (current) entries.push({ ...current, test: last || current.test })
      entries.push({ ...pending, test: result || undefined })
    }
    setBusy(true)
    try {
      setHistory(
        await gameHistory(scope, { revision: history.revision, entries: entries.slice(-10) }),
      )
      choose()
      keep('')
    } catch (error) {
      if (error instanceof StaleGame)
        toast.error(t('The game changed. Open it again before applying this edit.'))
      else toast.apiError(t('Could not save game'), error, { fallback: t('Please try again.') })
    } finally {
      setBusy(false)
    }
  }
  async function request(text: string) {
    if (result && current) {
      setBusy(true)
      try {
        const entries = [...history.entries.slice(0, -1), { ...current, test: result }]

        setHistory(await gameHistory(scope, { revision: history.revision, entries }))
      } catch (error) {
        if (error instanceof StaleGame)
          toast.error(t('The game changed. Open it again before applying this edit.'))
        else toast.apiError(t('Could not save game'), error, { fallback: t('Please try again.') })

        return
      } finally {
        setBusy(false)
      }
      if (!scroller.current) return
    }
    send(text)
    close()
  }
  async function open(file: File) {
    setBusy(true)
    try {
      const project = await readGameFile(file)

      if (input.current) choose(project)
    } catch (error) {
      toast.apiError(t('Invalid game project'), error, { fallback: t('Please try again.') })
    } finally {
      setBusy(false)
    }
  }
  function exportGame(offline: boolean) {
    if (!current) return
    try {
      saveGame(current.game, offline, current.media)
    } catch (error) {
      toast.apiError(t('Could not save game'), error, { fallback: t('Please try again.') })
    }
  }

  return (
    <div ref={scroller} inert={busy} className="@container min-h-0 space-y-4 overflow-y-auto p-1">
      {pending === null && <p role="status">{t('Invalid game project')}</p>}
      {test !== undefined ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong>
            {t('Game test')} · {t('Level')} {test + 1}
          </strong>
          <Button variant="secondary" size="sm" onClick={() => setTest(undefined)}>
            {t('Back')}
          </Button>
        </div>
      ) : pending ? (
        <div className="flex flex-wrap items-center gap-2">
          <strong className="grow">{current ? t('Proposed changes') : t('New game')}</strong>
          <Button variant="ghost" size="sm" onClick={() => choose()}>
            {t('Back')}
          </Button>
          <Button size="sm" onClick={() => void commit(true)}>
            {current ? t('Apply changes') : t('Use') + ' ' + pending.game.title}
          </Button>
          {replacing && (
            <p role="status">{t('Applying this project will replace the current media.')}</p>
          )}
          {adding && <p role="status">{t('This proposal includes new media.')}</p>}
        </div>
      ) : null}
      {snapshot ? (
        <Workspace
          key={epoch}
          base={current}
          {...{ snapshot, test, report, result, teamId, bot, choose, exportGame }}
          pending={!!pending}
          previous={
            previous?.game.title === snapshot.game.title
              ? (pending && last) || previous?.test
              : undefined
          }
          start={(i) => {
            scroller.current?.scrollTo(0, 0)
            report('')
            setTest(i)
          }}
          undo={history.entries.length > 1 ? () => void commit() : undefined}
          request={(text) => void request(text)}
        />
      ) : (
        <p>{t('Ask the Bot to create a game or try an example.')}</p>
      )}
      {test === undefined && (
        <div className="space-y-2">
          <strong>{t('New game')}</strong>
          <div className="flex flex-wrap gap-2">
            {[farol, ...games].map((game) => (
              <Button
                key={game.title}
                size="sm"
                variant="secondary"
                onClick={() => choose({ game, media: {} })}
              >
                {game.title}
              </Button>
            ))}
            <input
              type="file"
              hidden
              ref={input}
              accept=".json,.zip,application/json,application/zip"
              onChange={(e) => {
                const file = e.target.files?.[0]

                e.target.value = ''
                if (file) void open(file)
              }}
            />
            <Button size="sm" variant="secondary" onClick={() => input.current?.click()}>
              {t('Open project')}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
