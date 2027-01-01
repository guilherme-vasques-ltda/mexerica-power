// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Where what the person says or types passes through the saved requests on its way.
import type { LocalVoiceControlAction } from '../voice/control.ts'
import type { SkybergaGrant } from '../../../../../../../packages/skyberga/src/v1.3.ts'
import type { createQuickHostHooks } from '../quick-host.ts'
import type { SkybergaSavedHost } from './host.ts'

type Quick = Pick<ReturnType<typeof createQuickHostHooks>, 'onQuickText' | 'control' | 'forget'>

export function heardBy(
  saved: Pick<SkybergaSavedHost, 'hears' | 'cut'>,
  quick: Quick,
  controller: { grant(): SkybergaGrant | null | undefined },
  send: (grant: SkybergaGrant, text: string) => unknown,
) {
  return {
    instant: (text: string) => saved.hears(text, quick.onQuickText),
    control(action: LocalVoiceControlAction) {
      if (action === 'cancel') saved.cut()

      return quick.control(action)
    },
    /** Speech with "when" or a comma skips the instant commands, so it is heard here too. */
    send(text: string) {
      const grant = controller.grant()

      void saved.hears(text, () => {
        quick.forget()
        if (grant) send(grant, text)

        return { handled: false }
      })
    },
  }
}
