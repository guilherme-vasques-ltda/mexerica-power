import { t } from '../../i18n'
import { GuestNotice } from '../guest-bot/GuestNotice'

import type { Pickable } from '../../components/agent/PersonFace'

/** What putting the picked Bots in a channel means for the person who does it. */
export function PickedNotice({ picked }: { picked: Pickable[] }) {
  const bots = picked.filter((member) => member.agent)

  if (bots.length === 0) return null

  return (
    <>
      <p aria-live="polite" className="text-[12px] leading-snug text-secondary">
        {bots.some((bot) => !bot.guest && !bot.externalLinkId)
          ? t(
              'Adding your Bot lets everyone here talk to it. Anything that needs approval still waits for you in its own chat.',
            )
          : t(
              'Everyone here sees each message and decides for themselves whether to reply, as in any group chat.',
            )}
      </p>
      {bots.some((bot) => bot.guest) && <GuestNotice />}
    </>
  )
}
