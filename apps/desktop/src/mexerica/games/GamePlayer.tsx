import { useLayoutEffect, useRef, useState } from 'react'

import { t } from '../../i18n'

import { gameHtml } from './player'

import type { Game } from './project'

export function Player({
  game,
  test,
  report,
}: {
  game: Game
  test?: number
  report: (result: string) => void
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [html] = useState(() =>
    gameHtml(
      test === undefined ? game : { ...game, levels: game.levels.slice(0, test + 1) },
      test,
      true,
    ),
  )

  useLayoutEffect(() => {
    function finished(e: MessageEvent) {
      if (!frame.current || e.source !== frame.current.contentWindow || e.origin !== 'null') return
      const height = e.data?.height

      if (Number.isInteger(height) && height > 100 && height < 2000)
        frame.current.style.height = String(height) + 'px'
      if (test === undefined) return
      const phase = e.data?.phase

      if (phase === 'playing') report('')
      if (phase === 'win' || phase === 'lose')
        report(
          t('Game test') +
            ' · ' +
            t('Level') +
            ' ' +
            String(test + 1) +
            ' · ' +
            (phase === 'win' ? t('Victory') : t('Game over')),
        )
    }
    window.addEventListener('message', finished)

    return () => window.removeEventListener('message', finished)
  }, [test, report])

  return (
    <iframe
      ref={frame}
      sandbox="allow-scripts"
      title={test === undefined ? game.title : t('Game test')}
      className="block w-full rounded-xl border-0 h-[calc(75cqw+172px)]"
      srcDoc={html}
    />
  )
}
