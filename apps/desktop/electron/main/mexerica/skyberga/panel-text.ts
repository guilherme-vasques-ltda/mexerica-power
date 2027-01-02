// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { onAnnotation } from './annotations/host.ts'

import type { startCornerBrowser } from './corner-browser/desktop.ts'
import type { createDesktopSession } from './desktop-session.ts'
import type { createNumbersHost } from './numbers/host.ts'
import type { createQuickHostHooks } from './quick-host.ts'
import type { startSaved } from './saved/desktop.ts'

export function panelText(
  core: NonNullable<ReturnType<typeof createDesktopSession>>,
  {
    corner,
    requests,
    numbers,
    quick,
  }: {
    corner: ReturnType<typeof startCornerBrowser>
    requests?: ReturnType<typeof startSaved>
    numbers?: ReturnType<typeof createNumbersHost>
    quick: ReturnType<typeof createQuickHostHooks>
  },
) {
  return async (text: string) => {
    let local = false
    const annotation = await onAnnotation(core, text, {
      before: () => {
        local = true
        quick.forget({ blockRepeat: true })
      },
    })

    if (annotation) return annotation
    if (local) return { handled: false } as const
    const cornerResult = await corner.request(text)

    if (cornerResult) return cornerResult
    const heard = await requests?.hears(text)

    if (heard) return heard
    const result = await (numbers?.hears(text, () => quick.forget()) ?? quick.onQuickText(text))

    if (result.handled && result.ok) void requests?.recorder.instant(text, result.intent)

    return result
  }
}
