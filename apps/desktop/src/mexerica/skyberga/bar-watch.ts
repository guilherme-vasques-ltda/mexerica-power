// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { watchCopy } from '../../../../../packages/skyberga/src/watch-copy.ts'
import { watchActive } from '../../../../../packages/skyberga/src/watch.ts'
import { skyLanguage } from './copy.ts'
import type { BarView } from './bar-view.ts'
import type { BarWiring } from './PointHelp'

export function watchedBar(ordinary: BarView, bar?: BarWiring): BarView {
  const watch = bar?.update.watch

  if (!watch || ordinary.attention || bar?.update.step || bar?.update.saved) return ordinary
  const title = watchCopy(skyLanguage())[watch.phase]

  return {
    ...ordinary,
    title,
    short: title,
    detail: watch.app ?? null,
    tone: watchActive(watch.phase) ? 'brand' : ordinary.tone,
  }
}
