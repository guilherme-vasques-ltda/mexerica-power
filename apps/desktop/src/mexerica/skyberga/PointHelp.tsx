import { MousePointerClick } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { isWindows } from '../../lib/platform.ts'

import { sky } from './copy.ts'
import { NumbersRow, ShowNumbersButton } from './NumbersRow'
import { canPoint } from './point-rules.ts'
import { DEFAULT_SHORTCUTS, shortcutWords } from './shortcut-rules.ts'

import type {
  BarMove,
  BarProof,
  BarUpdate,
  PointHelp as Help,
  PointProblem,
} from '../../../../../packages/skyberga/src/bar.ts'
import type { SessionSnapshot } from './bridge.ts'
import type { SkyKey } from './copy.ts'
import type { NumbersAct } from './NumbersRow'
import type { VoiceLevels } from './PillFace'
import type { ReactNode } from 'react'

export type PointAct = 'start' | 'fix' | 'seen'
/** What the bar shows and what it asks of main. */
export type BarWiring = {
  update: BarUpdate
  onMove: (move: BarMove) => void
  onProof?: (proof: BarProof) => void
  onWatch?: (request: import('../../../../../packages/skyberga/src/watch.ts').WatchRequest) => void
  /** Continue, while a saved request waits for a password. */
  onCarryOn?: () => void
  onPoint?: (act: PointAct) => void
  /** Asked, and nothing said or done yet. */
  thinking?: boolean
  levels?: VoiceLevels
  onNumbers?: (act: NumbersAct) => void
  onNumberText?: (text: string) => void
  /** Over the box to write, while the bar is open. */
  above?: ReactNode
}

const PROBLEM: Record<PointProblem, SkyKey> = {
  accessibility: 'To point, turn on Accessibility for Mexerica in macOS.',
  screen: 'To see what you point at, turn on Screen Recording for Mexerica in macOS.',
  password: 'A password field is in use. Leave it, then point again.',
  own_app: 'I do not look inside Mexerica. Click something in another app.',
  protected: 'This app or page is protected, so I do not look at it. Click another one.',
  failed: 'I could not see what you clicked. Try once more.',
}

/** How to point, with a button that does it without the keys, or what is in the way of it. */
export function PointHelp({
  help: { problem, lesson },
  shortcut,
  onAct,
  after,
}: {
  help: Help
  shortcut: string
  onAct: (act: PointAct) => void
  after?: ReactNode
}) {
  const how = isWindows
    ? sky('Click what you want, or drag over an area. Esc leaves.')
    : sky('Hold {keys} and click what you want.', { keys: shortcutWords(shortcut) })
  const system = problem === 'accessibility' || problem === 'screen'

  return (
    <div
      data-point-help={problem ?? (lesson ? 'lesson' : 'how')}
      className="px-3 py-2.5 text-[12px] leading-4 text-secondary"
    >
      {!problem && lesson && <p className="font-bold text-main">{sky('Show me what you mean')}</p>}
      <div className="flex items-center gap-2">
        <p role={problem ? 'alert' : undefined} className="min-w-0 flex-1 break-words">
          {problem ? sky(PROBLEM[problem]) : how}
          {!problem && lesson && (
            <> {sky('For example: click a button and ask “what is this for?”')}</>
          )}
        </p>
        {!problem && lesson && (
          <Button size="xs" variant="ghost" onClick={() => onAct('seen')}>
            {sky('Got it')}
          </Button>
        )}
        <Button size="xs" variant="secondary" onClick={() => onAct(system ? 'fix' : 'start')}>
          {!system && <MousePointerClick aria-hidden size={13} />}
          {sky(system ? 'Open System Settings' : 'Point|do')}
        </Button>
        {after}
      </div>
    </div>
  )
}

/** The help in the bar, never beside something that waits for an answer. */
export function BarPoint({
  update,
  onPoint,
  onNumbers,
  onNumberText,
  state,
  shortcut = DEFAULT_SHORTCUTS.pointAndAsk,
}: Pick<BarWiring, 'update' | 'onPoint' | 'onNumbers' | 'onNumberText'> & {
  state?: SessionSnapshot['state']
  shortcut?: string
}) {
  // While it clicks there is nothing to offer; once it clicked, asking again is offered as before.
  const { numbers } = update

  if (numbers?.state === 'clicking') return null
  if (numbers && numbers.state !== 'clicked' && onNumbers)
    return <NumbersRow numbers={numbers} onNumbers={onNumbers} onText={onNumberText} />
  if (!onPoint || !canPoint({ update, onPoint }, state)) return null

  return (
    <PointHelp
      after={
        (numbers === null || numbers?.state === 'clicked') &&
        onNumbers && <ShowNumbersButton onNumbers={onNumbers} />
      }
      help={update.point ?? { problem: null, lesson: false }}
      shortcut={shortcut}
      onAct={onPoint}
    />
  )
}
