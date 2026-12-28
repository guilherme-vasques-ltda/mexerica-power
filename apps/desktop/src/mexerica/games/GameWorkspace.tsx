import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import GameAssets from './GameAssets'
import { Player } from './GamePlayer'
import GameReview from './GameReview'
import { Rules } from './Rules'

import type { Snapshot } from './gameHistory'

type Props = {
  snapshot: Snapshot
  base?: Snapshot
  pending: boolean
  teamId: string
  bot: string
  previous?: string
  test?: number
  result: string
  report: (value: string) => void
  choose: (next: Snapshot) => void
  start: (index: number) => void
  request: (text: string) => void
  undo?: () => void
  exportGame: (offline: boolean) => void
}
export default function Workspace({
  snapshot,
  base,
  pending,
  teamId,
  bot,
  previous,
  test,
  result,
  report,
  choose,
  start,
  request,
  undo,
  exportGame,
}: Props) {
  const { game, media } = snapshot

  return (
    <>
      <Player key={test ?? -1} game={game} media={media} test={test} report={report} />
      <GameReview
        snapshot={snapshot}
        previous={previous}
        result={result}
        request={pending ? undefined : request}
      />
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
              {undo && (
                <Button size="sm" variant="ghost" onClick={undo}>
                  {t('Undo')}
                </Button>
              )}
            </div>
          )}
          <Rules
            base={pending ? base?.game : undefined}
            game={game}
            edit={pending ? undefined : (next) => choose({ game: next, media })}
            test={start}
          />
          {!pending && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {t('Enemy speed')}
                {[1, 2, 3, 4, 5].map((speed) => (
                  <Button
                    key={speed}
                    variant="secondary"
                    size="sm"
                    disabled={game.speed === speed}
                    aria-pressed={game.speed === speed}
                    onClick={() => choose({ game: { ...game, speed }, media })}
                  >
                    {speed}
                  </Button>
                ))}
              </div>
              <GameAssets
                teamId={teamId}
                bot={bot}
                media={media}
                change={(next) => choose({ game, media: next })}
              />
            </>
          )}
        </>
      )}
    </>
  )
}
