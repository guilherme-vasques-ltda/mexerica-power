import { useRef, useState } from 'react'

import { api } from '../../api'
import { useTeamDirectory } from '../../components/agent/useTeamDirectory'
import { retitleChat, setChatInstructions } from '../../components/sidebar/agentSessions'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import {
  agentAvatarBackground,
  pickAgentAvatar,
  useAgentAvatarPick,
} from '../../lib/agentAvatarChoices'
import { trustedAvatarURL } from '../../lib/avatarUrl'
import { botAvatarBackground } from '../../lib/botAvatarBackgrounds'
import { announceChatTitle } from '../../lib/chatTitleEvents'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { saveBotIdentity } from '../../lib/saveBotIdentity'
import { useOpenChannels } from '../channels/useOpenChannels'
import { usePublicBots } from '../guest-bot/usePublicBots'
import { centerKey } from '../memory-center/queries'
import { derivedMexeriquinha, isMexeriquinha, mexeriquinhaArt } from '../mexeriquinhas'

import type { BotAvatarBackground } from '../../lib/botAvatarBackgrounds'

type Edits = {
  name?: string
  avatar?: string
  background?: BotAvatarBackground
  instructions?: string
  isPublic?: boolean
  teammatesMcp?: boolean
  role?: string
}

/**
 * What one Save covers for a Bot: its name, face, instructions and whether teammates may add it.
 * Only what the owner touched is kept here, so a field left alone follows what is saved.
 */
export function useBotDraft(teamId: string, bot: string, title: string, savedInstructions: string) {
  const [edits, setEdits] = useState<Edits>({})
  const [saving, setSaving] = useState(false)
  const [instructionSaves, setInstructionSaves] = useState(0)
  const inFlight = useRef(false)
  const currentAvatar = useAgentAvatarPick(bot)
  const photo = trustedAvatarURL(currentAvatar)
  // Only a Mexeriquinha is pressed in the picker; a legacy or unknown name shows the face the
  // id selects, with no role picked, until one is.
  const savedAvatar = !photo && isMexeriquinha(currentAvatar) ? currentAvatar : undefined
  const savedBackground = botAvatarBackground(agentAvatarBackground(bot))
  // Whether teammates may add this Bot to their chats, as the team directory has it for its owner.
  const viewerId = useCurrentUser()?.id
  const publicBots = usePublicBots()
  const listed = useTeamDirectory(teamId)
    ?.find((member) => member.id === viewerId)
    ?.bots.find((row) => row.sessionId === bot)
  const savedPublic = listed?.public
  const savedTeammatesMcp = listed?.teammatesMcp
  // A server with channels keeps what the Bot does; an older one has nowhere to put it.
  const { available: channels } = useOpenChannels(teamId)
  const savedRole = channels && listed ? (listed.role ?? '') : undefined

  const name = edits.name ?? title
  const avatar = edits.avatar ?? savedAvatar ?? undefined
  const background = edits.background ?? savedBackground
  const instructions = edits.instructions ?? savedInstructions
  const instructionsDirty = instructions !== savedInstructions
  const isPublic = edits.isPublic ?? savedPublic
  const teammatesMcp = edits.teammatesMcp ?? savedTeammatesMcp
  const role = edits.role ?? savedRole
  const dirty =
    (edits.name !== undefined && name.trim() !== title) ||
    avatar !== (savedAvatar ?? undefined) ||
    background !== savedBackground ||
    instructionsDirty ||
    isPublic !== savedPublic ||
    teammatesMcp !== savedTeammatesMcp ||
    role?.trim() !== savedRole

  const edit = (next: Edits) => setEdits((held) => ({ ...held, ...next }))
  // A part that saved leaves the draft, so a later failure retries only what is still unsaved.
  const saved = (...keys: (keyof Edits)[]) =>
    setEdits((held) => {
      const rest = { ...held }

      for (const key of keys) delete rest[key]

      return rest
    })

  async function save() {
    if (!name.trim() || !dirty || inFlight.current) return
    inFlight.current = true
    setSaving(true)
    try {
      const currentFace = photo ? undefined : (currentAvatar ?? derivedMexeriquinha(bot))

      await saveBotIdentity(
        title,
        name,
        { avatar: currentFace, background: savedBackground },
        // Without a pick a character keeps its stored name, so a new tint alone still saves;
        // a photo stays as it is.
        { avatar: avatar ?? currentFace, background },
        {
          rename: async (nextName) => {
            const result = await api.agentRenameConversation(bot, nextName, teamId)

            announceChatTitle({ sessionId: bot, teamId, title: result.title })
            await retitleChat(queryClient, teamId, bot, result.title)
            saved('name')
          },
          setAvatar: async (nextAvatar, nextBackground) => {
            await pickAgentAvatar(
              bot,
              nextAvatar,
              () => api.agentSetConversationAvatar(bot, nextAvatar, teamId, nextBackground),
              nextBackground,
            )
            saved('avatar', 'background')
          },
        },
      )
      if (instructionsDirty) {
        const result = await api.agentSetBotInstructions(bot, instructions, teamId)

        await setChatInstructions(queryClient, teamId, bot, result.instructions)
        saved('instructions')
        setInstructionSaves((count) => count + 1)
      }
      if (isPublic !== undefined && isPublic !== savedPublic) {
        await api.agentSetBotPublic(bot, teamId, isPublic)
        await queryClient.invalidateQueries({ queryKey: queryKeys.teamDirectory(teamId) })
        // A public Bot has no notebook, so Memory asks again what there is.
        if (viewerId)
          await queryClient.invalidateQueries({ queryKey: centerKey({ teamId, userId: viewerId }) })
        saved('isPublic')
      }
      if (teammatesMcp !== undefined && teammatesMcp !== savedTeammatesMcp) {
        await api.agentSetTeammatesMcp(bot, teamId, teammatesMcp)
        await queryClient.invalidateQueries({ queryKey: queryKeys.teamDirectory(teamId) })
        saved('teammatesMcp')
      }
      if (role !== undefined && role.trim() !== savedRole) {
        await window.api.mexericaSetBotRole(teamId, bot, role.trim())
        await queryClient.invalidateQueries({ queryKey: queryKeys.teamDirectory(teamId) })
        saved('role')
      }
      setEdits({})
    } catch (error) {
      toast.apiError(t('Could not save Bot'), error, {
        fallback: t('Check your connection and try again.'),
      })
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  // A restore is already saved: a text typed and undone before it must not come back as an edit.
  async function restored(text: string) {
    await setChatInstructions(queryClient, teamId, bot, text)
    saved('instructions')
  }

  return {
    name,
    avatar,
    background,
    instructions,
    instructionsDirty,
    instructionSaves,
    isPublic: publicBots ? isPublic : undefined,
    teammatesMcp,
    role,
    photo,
    defaultArt: photo ? undefined : mexeriquinhaArt(bot, currentAvatar),
    dirty,
    saving,
    edit,
    restored,
    discard: () => setEdits({}),
    save,
  }
}

export type BotDraft = ReturnType<typeof useBotDraft>
