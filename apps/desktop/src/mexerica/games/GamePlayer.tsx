import { useLayoutEffect, useRef, useMemo } from 'react'
import { t } from '../../i18n'
import { useFrameRestarts } from '../svg-frame/frameRestarts'
import { gameHtml } from './player'
import type { Game } from './project'
import type { GameMedia } from './media'

function summary(data: DOMStringMap) {
  const end =
    data.reason === 'win'
      ? t('Victory')
      : data.reason === 'time'
        ? t('Time ran out')
        : t('No lives left')

  return [
    t('Game test'),
    t('Level') + ' ' + String(data.level),
    end,
    t('Duration') + ' ' + (Number(data.elapsedMs) / 1000).toFixed(2) + ' s',
    t('Lives') + ' ' + String(data.lives),
    t('Collisions') + ' ' + String(data.hits),
    t('Power uses') + ' ' + String(data.powers),
    t('Movement') + ' ' + (data.moved === 'true' ? t('Yes') : t('No')),
    t('Items') + ' ' + String(data.score),
  ].join(' · ')
}

export function Player({
  game,
  media,
  test,
  report,
}: {
  game: Game
  media: GameMedia
  test?: number
  report: (result: string) => void
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const html = useMemo(() => {
    if (test === undefined) return gameHtml(game, undefined, true, media)
    const story =
      game.story && test < game.levels.length - 1 ? { ...game.story, ending: '' } : game.story

    return gameHtml({ ...game, story, levels: game.levels.slice(0, test + 1) }, test, true, media)
  }, [game, media, test])

  useLayoutEffect(() => {
    function finished(e: MessageEvent) {
      if (!frame.current || e.source !== frame.current.contentWindow || e.origin !== 'null') return
      const height = e.data?.height

      if (Number.isInteger(height) && height > 100 && height < 2000)
        frame.current.style.height = String(height) + 'px'
      const phase = e.data?.phase

      if (phase === 'playing') report('')
      if (phase === 'win' || phase === 'lose') report(summary(e.data))
    }
    window.addEventListener('message', finished)

    return () => window.removeEventListener('message', finished)
  }, [report])

  return (
    <iframe
      key={useFrameRestarts()}
      ref={frame}
      sandbox="allow-scripts"
      title={test === undefined ? game.title : t('Game test')}
      className="block w-full rounded-xl border-0 h-[calc(75cqw+172px)]"
      srcDoc={html}
    />
  )
}
