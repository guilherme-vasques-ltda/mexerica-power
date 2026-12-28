import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { LevelEditor } from './LevelEditor'
import { labels } from './player'

import type { Game } from './project'

function lines(game: Game) {
  const strings = labels(game.layout === 'fixed')
  const theme = { reef: t('Reef'), orbit: t('Orbit'), grove: t('Grove') }
  const ai = { bounce: t('Bounce'), hunt: t('Chase'), patrol: t('Patrol') }

  return [
    [
      game.title,
      t('Theme') + ' ' + theme[game.theme],
      t('Lives') + ' ' + String(game.lives),
      t('Enemy speed') + ' ' + String(game.speed),
      game.controls
        ? t('Controls') +
          ' ' +
          (game.controls === 'drag' ? t('Drag to move') : strings[game.controls])
        : '',
      game.story ? t('Player character') + ' ' + game.story.hero : '',
      game.story ? t('Opening') + ' ' + game.story.opening : '',
      game.story ? t('Ending') + ' ' + game.story.ending : '',
      game.layout
        ? ''
        : game.levels.some((l) => !l.points && l.goal !== 'survive')
          ? t('The map changes with the time limit.')
          : '',
    ],
    ...game.levels.map((level) => [
      level.goal === 'deliver' && level.home ? strings.deliverHome : strings[level.goal],
      level.goal === 'survive' ? '' : t('Target|game') + ' ' + String(level.target),
      t('Time limit') + ' ' + String(level.seconds) + ' s',
      t('Enemies') + ' ' + String(level.enemies),
      ai[level.ai],
      t('Gravity') + ' ' + String(level.gravity),
      t('Wrap edges') + ' ' + (level.wrap ? t('Yes') : t('No')),
      t('Power') + ' ' + (level.power ? strings[level.power] : t('None')),
      level.item
        ? t('Items') +
          ' ' +
          { key: t('Key'), battery: t('Battery'), flare: t('Signal flare') }[level.item]
        : '',
      level.beat ?? '',
      level.home || level.points
        ? [level.home ?? [360, 296], ...(level.points ?? [])]
            .map((point) => point.join(','))
            .join(' · ')
        : '',
    ]),
  ]
}

export function Rules({
  game,
  base,
  test,
  edit,
}: {
  game: Game
  base?: Game
  edit?: (game: Game) => void
  test: (index: number) => void
}) {
  const before = base ? lines(base) : []
  const after = lines(game)

  return (
    <div className="space-y-3">
      {Array.from({ length: Math.max(before.length, after.length) }, (_, i) => {
        const row = after[i]
        const prior = before[i]

        return (
          <div key={i} className="space-y-1">
            {i > 0 && (
              <div className="flex items-center justify-between">
                <strong>
                  {t('Level')} {i}
                </strong>
                {row && (
                  <Button size="xs" variant="secondary" onClick={() => test(i - 1)}>
                    {t('Test')}
                  </Button>
                )}
              </div>
            )}
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-secondary">
              {(row ?? prior).map((_, j) => {
                const old = prior?.[j]
                const value = row?.[j]
                const changed = base && old !== value

                if (i > 0 && j === (row ?? prior).length - 1 && (value || old))
                  return (
                    <details key={j} className="max-w-full">
                      <summary className="cursor-pointer">
                        {t('Map')}
                        {changed ? ' · ' + t('Proposed changes') : ''}
                      </summary>
                      {changed && old && <del>{old} </del>}
                      {value}
                    </details>
                  )

                return (
                  <span key={j} dir="auto" className="break-words [overflow-wrap:anywhere]">
                    {changed && old && <del>{old} </del>}
                    {changed ? <strong className="text-main">{value}</strong> : value}
                  </span>
                )
              })}
            </div>
            {i > 0 && edit && (
              <LevelEditor
                key={JSON.stringify(game.levels[i - 1])}
                game={game}
                index={i - 1}
                edit={edit}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}
