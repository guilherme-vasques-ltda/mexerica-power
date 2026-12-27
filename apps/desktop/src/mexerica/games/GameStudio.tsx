import { Gamepad2, X } from 'lucide-react'
import { useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { games } from './examples'
import { Player } from './GamePlayer'
import { saveGame } from './player'
import { isGame, parseProposal, revise } from './project'
import { Rules } from './Rules'

import type { Game, Proposal } from './project'

function restore(key: string): Game[] {
  const raw = localStorage.getItem(key)

  if (!raw) return []
  const history: unknown = JSON.parse(raw)

  if (!Array.isArray(history) || history.length > 10 || !history.every(isGame))
    throw new Error('Invalid game history')

  return history
}
function load(key: string) {
  try {
    return restore(key)
  } catch {
    return null
  }
}

export default function GameStudio({
  scope,
  proposal,
  insert,
  close,
}: {
  scope: string
  proposal?: Proposal
  insert: (text: string) => void
  close: () => void
}) {
  const key = 'mexerica-games:' + scope
  const scroller = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [history, setHistory] = useState(() => load(key))
  const current = history?.at(-1)
  const [pending, review] = useState<Game | null | undefined>(
    () => proposal && revise(current, proposal),
  )
  const [test, setTest] = useState<number>()
  const [result, report] = useState('')
  const game = pending ?? current

  function choose(next?: Game) {
    scroller.current?.scrollTo(0, 0)
    review(next)
    setTest(undefined)
    report('')
  }
  function commit(next: Game[]) {
    try {
      localStorage.setItem(key, JSON.stringify(next))
      setHistory(next)
      choose()
    } catch (error) {
      toast.apiError(t('Could not save game'), error, { fallback: t('Please try again.') })
    }
  }
  async function open(file: File) {
    try {
      const value = file.size <= 8192 && parseProposal(await file.text())

      if (!input.current) return
      if (!isGame(value)) return toast.error(t('Invalid game project'))
      choose(value)
    } catch (error) {
      toast.apiError(t('Invalid game project'), error, { fallback: t('Please try again.') })
    }
  }
  function exportGame(offline: boolean) {
    if (!current) return
    try {
      saveGame(current, offline)
    } catch (error) {
      toast.apiError(t('Could not save game'), error, { fallback: t('Please try again.') })
    }
  }

  return (
    <aside
      aria-label={t('Game studio')}
      className="absolute inset-0 z-10 flex min-h-0 flex-col gap-3 bg-surface-panel p-4 text-[13px] text-main @[820px]/channel:static @[820px]/channel:w-[52%] @[820px]/channel:max-w-[680px] @[820px]/channel:shrink-0"
    >
      <div className="flex items-center gap-2">
        <Gamepad2 size={18} />
        <h2 className="grow text-[15px] font-semibold">{t('Game studio')}</h2>
        <IconButton icon={<X />} label={t('Close')} onClick={close} />
      </div>
      <div ref={scroller} className="@container min-h-0 space-y-4 overflow-y-auto p-1">
        {!history ? (
          <div>
            {t('Invalid game project')}{' '}
            <Button size="sm" onClick={() => setHistory(load(key))}>
              {t('Retry')}
            </Button>
          </div>
        ) : (
          <>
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
                <strong className="grow">{t('Proposed changes')}</strong>
                <Button variant="ghost" size="sm" onClick={() => choose()}>
                  {t('Back')}
                </Button>
                <Button size="sm" onClick={() => commit([...history.slice(-9), pending])}>
                  {t('Apply changes')}
                </Button>
              </div>
            ) : null}
            {game ? (
              <>
                <Player
                  key={JSON.stringify([game, test])}
                  game={game}
                  test={test}
                  report={report}
                />
                {result && <p role="status">{result}</p>}
                {test === undefined && (
                  <>
                    {!pending && (
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" onClick={() => exportGame(true)}>
                          {t('Export offline game')}
                        </Button>
                        <Button variant="secondary" size="sm" onClick={() => exportGame(false)}>
                          {t('Save project')}
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            insert(
                              '/ajustar ' +
                                JSON.stringify(game) +
                                (result ? '\n' + result : '') +
                                '\n',
                            )
                            close()
                          }}
                        >
                          {t('Ask for changes')}
                        </Button>
                        {history.length > 1 && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => commit(history.slice(0, -1))}
                          >
                            {t('Undo')}
                          </Button>
                        )}
                      </div>
                    )}
                    <Rules
                      base={pending ? current : undefined}
                      game={game}
                      edit={pending ? undefined : choose}
                      test={(i) => {
                        scroller.current?.scrollTo(0, 0)
                        report('')
                        setTest(i)
                      }}
                    />
                    {!pending && (
                      <div className="flex flex-wrap items-center gap-2">
                        {t('Difficulty')}
                        {[1, 2, 3, 4, 5].map((speed) => (
                          <Button
                            key={speed}
                            variant="secondary"
                            size="sm"
                            disabled={game.speed === speed}
                            aria-pressed={game.speed === speed}
                            onClick={() => choose({ ...game, speed })}
                          >
                            {speed}
                          </Button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </>
            ) : (
              <p>{t('Ask the Bot to create a game or try an example.')}</p>
            )}
            {test === undefined && (
              <div className="space-y-2">
                <strong>{t('New game')}</strong>
                <div className="flex flex-wrap gap-2">
                  {games.map((example) => (
                    <Button
                      key={example.theme}
                      size="sm"
                      variant="secondary"
                      onClick={() => choose(example)}
                    >
                      {example.title}
                    </Button>
                  ))}
                  <input
                    type="file"
                    hidden
                    ref={input}
                    accept=".json,application/json"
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
          </>
        )}
      </div>
    </aside>
  )
}
