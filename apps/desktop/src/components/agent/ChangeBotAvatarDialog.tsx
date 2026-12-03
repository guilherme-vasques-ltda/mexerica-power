// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { Loader2 } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { t } from '../../i18n'
import {
  agentAvatarBackground,
  agentAvatarPick,
  pickAgentAvatar,
  receiveAgentAvatars,
} from '../../lib/agentAvatarChoices'
import { trustedAvatarURL } from '../../lib/avatarUrl'
import { botAvatarBackground, botAvatarBackgroundColor } from '../../lib/botAvatarBackgrounds'
import { closeChangeBotAvatar, useChangeBotAvatarRequest } from '../../lib/changeBotAvatar'
import { MexeriquinhaPicker } from '../../mexerica/MexeriquinhaPicker'
import {
  derivedMexeriquinha,
  isMexeriquinha,
  mexeriquinhaArt,
  mexeriquinhaUrl,
} from '../../mexerica/mexeriquinhas'
import { AvatarPicker } from '../../views/settings/AvatarPicker'
import { Modal } from '../Modal'
import { Button } from '../ui/button'
import { toast } from '../ui/toast'

import { AvatarBackgroundPicker } from './AvatarBackgroundPicker'

import type { BotAvatarBackground } from '../../lib/botAvatarBackgrounds'
import type { ChangeBotAvatarRequest } from '../../lib/changeBotAvatar'
import type React from 'react'

/** Mounted once: the face picker `openChangeBotAvatar` asks for. */
export function ChangeBotAvatarHost() {
  const request = useChangeBotAvatarRequest()

  return request ? <ChangeBotAvatarDialog key={request.botId} request={request} /> : null
}

/** The face the dialog's preview shows: a still character on the size the picker draws it. */
const PREVIEW = 64

/** A Bot's face, picked again by role, as "+ New Bot" offers, or an uploaded photo. */
export function ChangeBotAvatarDialog({
  request: { teamId, botId, title },
}: {
  request: ChangeBotAvatarRequest
}) {
  const [stored] = useState(() => agentAvatarPick(botId))
  // A Bot wearing a photo has no character picked, so any choice is a change.
  const [photo] = useState(() => trustedAvatarURL(stored))
  // Only a Mexeriquinha is a choice the picker presses. A legacy character, an unknown name or
  // none presses nothing: the Bot shows the face its id selects until a role is picked.
  const [current] = useState(() =>
    !photo && isMexeriquinha(stored) ? (stored ?? undefined) : undefined,
  )
  const [picked, setPicked] = useState(current)
  const [savedBackground] = useState(() => botAvatarBackground(agentAvatarBackground(botId)))
  const [background, setBackground] = useState<BotAvatarBackground>(savedBackground)
  const [preview, setPreview] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // The art under the pointer, else the pick, else what the Bot wears now.
  const face = preview ?? (picked || !photo ? mexeriquinhaArt(botId, picked ?? stored) : undefined)
  const tint = botAvatarBackground(background)

  async function upload(image: Uint8Array) {
    const requestedAt = Date.now()
    const { avatar } = await api.agentUploadConversationAvatar(botId, image, teamId)

    receiveAgentAvatars([{ sessionId: botId, avatar }], requestedAt)
    closeChangeBotAvatar()
  }

  async function save() {
    if (busy) return
    // Without a pick, a photo stays as it is; a character keeps its name and takes the tint.
    const name = picked ?? (photo ? undefined : (stored ?? derivedMexeriquinha(botId)))

    if (!name || (picked === current && background === savedBackground)) {
      closeChangeBotAvatar()

      return
    }
    setBusy(true)

    try {
      // Shown everywhere at once; the old face comes back if the save fails.
      await pickAgentAvatar(
        botId,
        name,
        () => api.agentSetConversationAvatar(botId, name, teamId, background),
        background,
      )
      closeChangeBotAvatar()
    } catch (err) {
      toast.apiError(t('Could not change avatar'), err)
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      title={t('Change avatar')}
      appearance="prompt"
      width={480}
      // A search narrows the list: a fixed height keeps the dialog still under the pointer.
      fillHeight
      // The search field takes focus itself; the face would open covered by "Change photo".
      focusFirstControl={false}
      onClose={closeChangeBotAvatar}
    >
      <form
        className="titlebar-no-drag flex h-full min-h-0 flex-col gap-3 px-5 pt-1 pb-5"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        {/* A picked tint shows behind the character; none, or a photo, has no disc. */}
        <div
          className={clsx(
            'shrink-0 [&_img]:[background:var(--bot-avatar-background)]',
            face && '[&_img]:object-contain',
          )}
          style={
            {
              '--bot-avatar-background':
                face && tint !== 'none' ? botAvatarBackgroundColor(tint) : 'none',
            } as React.CSSProperties
          }
        >
          <AvatarPicker
            src={face ? mexeriquinhaUrl(face, 'livre-1', PREVIEW) : photo}
            name={title ?? ''}
            onUpload={upload}
          />
        </div>
        {!picked && !photo && (
          <p className="shrink-0 text-[12px] text-tertiary">
            {t('No role picked yet. This is its default face.')}
          </p>
        )}
        <div className="flex min-h-0 flex-1 flex-col">
          <MexeriquinhaPicker
            value={picked}
            onPick={setPicked}
            onPreview={setPreview}
            listClassName="flex-1"
          />
        </div>
        <div className="shrink-0">
          <AvatarBackgroundPicker value={background} onChange={setBackground} />
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-main">{title}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={closeChangeBotAvatar}
          >
            {t('Cancel')}
          </Button>
          <Button type="submit" variant="neutral" size="sm" disabled={busy}>
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {t('Save')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
