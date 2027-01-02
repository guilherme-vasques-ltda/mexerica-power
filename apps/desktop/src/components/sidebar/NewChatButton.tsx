// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the upstream update adds its lines */
import { Bot, Plus, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { useStableCallback } from '../../hooks/useStableCallback'
import { locale, t } from '../../i18n'
import { receiveAgentAvatars } from '../../lib/agentAvatarChoices'
import { usable } from '../../lib/agentName'
import { usePublicBots } from '../../mexerica/guest-bot/usePublicBots'
import { QuickQuestionMenuItem } from '../../mexerica/quick-question/QuickQuestionMenuItem'
import { ChannelMark } from '../../mexerica/channels/ChannelMark'
import { useOpenChannels } from '../../mexerica/channels/useOpenChannels'
import { binding, newBotBinding } from '../../mexerica/engine/newBot'
import { useBotVps } from '../../mexerica/engine/useBotVps'
import { FirstUseGuide } from '../../mexerica/first-use/FirstUseGuide'
import { connectExternalBot } from '../../mexerica/bot-bridge/connectExternalBot'
import { AgentConnectDialog } from '../../mexerica/bot-bridge/AgentConnectDialog'
import { useExternalBots, useExternalCapabilities } from '../../mexerica/bot-bridge/useExternalBots'
import { hasComputer } from '../../mexerica/computer/here'
import { derivedMexeriquinha } from '../../mexerica/mexeriquinhas'
import { OIncognitoRow } from '../../mexerica/reserved-bots/OIncognitoRow'
import { BotIdentityFields } from '../agent/BotIdentityFields'
import { useNewConversationRuntime } from '../agent/panel/useNewConversationRuntime'
import { PublicBotField } from '../agent/PublicBotField'
import { createBotChannel } from '../channels/botChannel'
import { Modal } from '../Modal'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../ui/menu'
import { toast } from '../ui/toast'

import { BotStartIntro } from './BotStartIntro'
import {
  LazyBotImportDialog,
  LazyBotTemplateDialog,
  LazyBotTemplatePicker,
  LazyConnectAiStep,
  LazyFindChannel,
  LazyNewGroupChatDialog,
} from './NewChatLazyDialogs'

import type { BotAvatarBackground } from '../../lib/botAvatarBackgrounds'
import type { ReactNode } from 'react'

/** "+" on Bots: a new Bot, with the face and name picked here, or a new group chat with its members. */
export function NewChatButton({
  teamId,
  onCreated,
  empty = false,
  visible = true,
  firstBot = false,
  agentsMenu,
}: {
  /** Berga's new screen: this "+" is the Agents', so channels have their own. */
  agentsMenu?: ReactNode
  teamId: string
  empty?: boolean
  visible?: boolean
  firstBot?: boolean
  onCreated: (sessionId: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [connecting, setConnecting] = useState(false)
  // Counts the AIs that became ready while connecting, so the form goes on with the Bot it held.
  const [connected, setConnected] = useState(0)
  // Set when Back leaves "Connect your AI" with no AI: Create then explains and waits for the
  // person to reopen the step, rather than opening the same step again by itself.
  const [declined, setDeclined] = useState(false)
  const [needsAi, setNeedsAi] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [groupOpen, setGroupOpen] = useState(false)
  const [finding, setFinding] = useState(false)
  const openChannels = useOpenChannels(teamId)
  const externalBots = useExternalBots(teamId)
  const connectingExternal = useRef(false)
  const externalOffer = useExternalCapabilities(teamId)
  const offersGrok =
    externalBots.available && externalOffer.providers.some((provider) => provider.id === 'grok')
  const [agentDialog, setAgentDialog] = useState<'capy' | 'devin'>()
  const [pickerOpen, setPickerOpen] = useState(false)
  const [template, setTemplate] = useState<{ id: string; version: string } | null>(null)

  // Mexerica: no form; the new chat opens on its page with the steps in Grok.
  const connectExternal = (provider: 'grok' | 'muse' | 'dots' = 'grok') => {
    // The connection makes a key that outlives the browser's session.
    if (!hasComputer()) {
      toast.info(
        t('To connect {name}, use the Mexerica app on your computer.', {
          name: { grok: 'Grok', muse: 'Muse', dots: 'Dots' }[provider],
        }),
      )

      return
    }
    if (connectingExternal.current) return
    connectingExternal.current = true
    void connectExternalBot(teamId, externalBots.links, provider)
      .then((channel) => {
        void externalBots.refresh()
        onCreated(channel)
      })
      .catch((error: unknown) => toast.apiError(t('Could not connect the Bot'), error))
      .finally(() => {
        connectingExternal.current = false
      })
  }
  const created = (sessionId: string) => {
    setOpen(false)
    onCreated(sessionId)
  }

  return (
    <>
      {empty ? (
        <BotStartIntro
          firstBot={firstBot}
          visible={visible}
          onCreate={() => setOpen(true)}
          guide={
            <FirstUseGuide
              teamId={teamId}
              onConnectAi={() => {
                setConnecting(true)
                setOpen(true)
              }}
            />
          }
          onTemplate={() => setPickerOpen(true)}
          onImport={() => setImportOpen(true)}
          onExternal={offersGrok ? () => connectExternal() : undefined}
        />
      ) : (
        <Menu>
          <MenuTrigger
            aria-label={t('New')}
            title={t('New')}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
            className={
              agentsMenu === undefined
                ? 'ml-auto inline-flex h-5 w-5 items-center justify-center rounded text-tertiary hover:bg-[var(--sidebar-overlay-hover)] hover:text-secondary'
                : 'inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-tertiary outline-none hover:bg-state-hover hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus'
            }
          >
            <Plus
              className={agentsMenu === undefined ? 'h-3.5 w-3.5' : 'size-4'}
              strokeWidth={agentsMenu === undefined ? 2 : 1.8}
            />
          </MenuTrigger>
          <MenuContent>
            <MenuItem icon={<Bot className="size-3.5" />} onClick={() => setOpen(true)}>
              {t('New Bot')}
            </MenuItem>
            {agentsMenu}
            {agentsMenu === undefined && (
              <MenuItem icon={<ChannelMark size={16} />} onClick={() => setGroupOpen(true)}>
                {t('New Group Chat')}
              </MenuItem>
            )}
            {agentsMenu === undefined && openChannels.available && (
              <MenuItem icon={<Search className="size-3.5" />} onClick={() => setFinding(true)}>
                {t('Find a channel')}
              </MenuItem>
            )}
            <QuickQuestionMenuItem teamId={teamId} />
            {offersGrok && (
              <MenuItem onClick={() => connectExternal()}>{t('Connect external Bot')}</MenuItem>
            )}
            {externalBots.available &&
              externalOffer.providers.some((provider) => provider.id === 'muse') && (
                <MenuItem onClick={() => connectExternal('muse')}>{t('Connect Muse')}</MenuItem>
              )}
            {externalBots.available &&
              externalOffer.providers.some((provider) => provider.id === 'dots') && (
                <MenuItem onClick={() => connectExternal('dots')}>
                  {t('Connect Dots (ChatGPT)')}
                </MenuItem>
              )}
            {externalBots.available && externalOffer.agents.includes('capy') && (
              <MenuItem onClick={() => setAgentDialog('capy')}>
                {t('Talk to a Capy Captain')}
              </MenuItem>
            )}
            {externalBots.available && externalOffer.agents.includes('devin') && (
              <MenuItem onClick={() => setAgentDialog('devin')}>{t('Talk to Devin')}</MenuItem>
            )}
          </MenuContent>
        </Menu>
      )}
      {agentDialog && (
        <AgentConnectDialog
          teamId={teamId}
          provider={agentDialog}
          onClose={() => setAgentDialog(undefined)}
          onCreated={(channel) => {
            setAgentDialog(undefined)
            void externalBots.refresh()
            onCreated(channel)
          }}
        />
      )}
      {open && (
        <Modal
          open
          title={connecting ? t('Connect your AI') : t('New Bot')}
          appearance="prompt"
          width={connecting ? 600 : 440}
          onClose={() => {
            if (connecting) return setConnecting(false)
            setOpen(false)
            setDeclined(false)
            setNeedsAi(false)
          }}
        >
          <div className="titlebar-no-drag px-5 pt-1 pb-5">
            {connecting && (
              <div className="space-y-4 pt-3">
                <LazyConnectAiStep
                  teamId={teamId}
                  onReady={() => {
                    setConnecting(false)
                    setDeclined(false)
                    setNeedsAi(false)
                    setConnected((count) => count + 1)
                  }}
                />
                <div className="flex justify-end">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setDeclined(true)
                      setConnecting(false)
                    }}
                  >
                    {t('Back')}
                  </Button>
                </div>
              </div>
            )}
            <div hidden={connecting}>
              <NewBotForm
                teamId={teamId}
                onCreated={created}
                onNeedRuntime={() => (declined ? setNeedsAi(true) : setConnecting(true))}
                connected={connected}
              />
              {needsAi && (
                <div role="alert" className="mt-3 space-y-2 text-[13px] text-secondary">
                  <p>{t('Your Bot needs an AI to think with before it can be created.')}</p>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setNeedsAi(false)
                      setConnecting(true)
                    }}
                  >
                    {t('Connect your AI')}
                  </Button>
                </div>
              )}
              <div className="mt-3 flex flex-wrap gap-1">
                <Button
                  variant="ghost"
                  onClick={() => {
                    setOpen(false)
                    setPickerOpen(true)
                  }}
                >
                  {t('Start from a template…')}
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setOpen(false)
                    setImportOpen(true)
                  }}
                >
                  {t('Import Bots')}
                </Button>
              </div>
            </div>
          </div>
        </Modal>
      )}
      {groupOpen && (
        <LazyNewGroupChatDialog
          key={teamId}
          teamId={teamId}
          onClose={() => setGroupOpen(false)}
          onCreated={(sessionId) => {
            setGroupOpen(false)
            onCreated(sessionId)
          }}
        />
      )}
      {finding && (
        <LazyFindChannel
          teamId={teamId}
          onClose={() => setFinding(false)}
          onOpen={(sessionId) => {
            setFinding(false)
            onCreated(sessionId)
          }}
        />
      )}
      {pickerOpen && (
        <LazyBotTemplatePicker
          before={
            <OIncognitoRow
              teamId={teamId}
              onOpen={(sessionId) => {
                setPickerOpen(false)
                onCreated(sessionId)
              }}
            />
          }
          packages={{
            teamId,
            onOpen: (sessionId) => {
              setPickerOpen(false)
              onCreated(sessionId)
            },
          }}
          onClose={() => setPickerOpen(false)}
          onPick={(picked) => {
            setPickerOpen(false)
            setTemplate(picked)
          }}
        />
      )}
      {template && (
        <LazyBotTemplateDialog
          key={template.id}
          teamId={teamId}
          template={template}
          onClose={() => setTemplate(null)}
          onOpen={onCreated}
        />
      )}
      {importOpen && (
        <LazyBotImportDialog
          teamId={teamId}
          onClose={() => setImportOpen(false)}
          onOpen={onCreated}
        />
      )}
    </>
  )
}

/** Pick a face, type a name, and the Bot exists with exactly those. */
function NewBotForm({
  teamId,
  onCreated,
  onNeedRuntime,
  connected,
}: {
  teamId: string
  onCreated: (sessionId: string) => void
  onNeedRuntime: () => void
  /** Goes up each time an AI was connected from here: the Bot is then made, as asked. */
  connected: number
}) {
  // A Mexeriquinha as the server would derive one, picked here and sent as the Bot's avatar, so
  // the face shown while the name is typed is the face the Bot has once it exists.
  const [avatar, setAvatar] = useState(() => derivedMexeriquinha(crypto.randomUUID()))
  const [background, setBackground] = useState<BotAvatarBackground>('none')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [coordinate, setCoordinate] = useState(false)
  const [linkedEngine, setLinkedEngine] = useState<{ id: string; model?: string }>()
  // A new Bot is private until its maker makes it public.
  const publicBots = usePublicBots()
  const [isPublic, setIsPublic] = useState(false)
  const [createdBot, setCreatedBot] = useState<{
    sessionId: string
    title: string
    avatar: string
  } | null>(null)
  const channel = useRef<string | null>(null)
  const creating = useRef(false)
  const {
    botComputer,
    engineEnabled,
    newConversationSessionConfig: pick,
    newConversationRuntime: current,
    runtimeInstances,
    runtimeInstancesLoading: loading,
    runtimeInstancesError: runtimeError,
  } = useNewConversationRuntime(teamId, 'bot')
  const vps = useBotVps(engineEnabled ? runtimeInstances : [], current, busy || Boolean(createdBot))
  const runtime = vps.selected ?? current
  const model = vps.selected ? vps.selected.local?.engine?.model : pick.model
  const engine =
    runtime?.provider === 'mexerica-engine' ||
    (engineEnabled &&
      linkedEngine &&
      linkedEngine.id === runtime?.id &&
      linkedEngine.model === model)

  const resume = useStableCallback(() => void create())
  const resumed = useRef(0)

  // The AI is ready as soon as it is connected; its runtime lists a moment later.
  useEffect(() => {
    if (resumed.current === connected || !runtime || !usable(runtime) || runtime.deletion) return
    resumed.current = connected
    if (engine && coordinate) return
    resume()
  }, [connected, runtime, resume, engine, coordinate])

  async function create() {
    const title = name.trim()

    if (!title || creating.current || loading || vps.missing) return
    if (runtimeError) {
      toast.apiError(t('Could not load runtimes'), runtimeError)

      return
    }
    if (!runtime || !usable(runtime) || runtime.deletion) {
      onNeedRuntime()

      return
    }
    creating.current = true
    setBusy(true)
    try {
      const startedAt = Date.now()
      let bot = createdBot

      if (!bot) {
        const target = engineEnabled
          ? await newBotBinding(teamId, runtime, botComputer, model)
          : binding(runtime)

        if (coordinate && !engine && target.agentRuntime === 'mexerica-engine') {
          setLinkedEngine({ id: runtime.id, model })
          setCoordinate(false)
          setBusy(false)

          return
        }
        bot = await api.agentCreateBot(teamId, {
          onboarding: true,
          locale,
          ...(coordinate && !engine ? { starter: 'coordinate' as const } : {}),
          title,
          public: isPublic,
          avatar,
          ...(background === 'none' ? {} : { background }),
          ...target,
        })
      }

      setCreatedBot(bot)
      receiveAgentAvatars([bot], startedAt)
      // A Bot is talked to in its own chat: a channel with the Bot in it.
      channel.current ??= await createBotChannel(teamId, bot.sessionId)
      await api.agentStartBotOnboarding(bot.sessionId, teamId, channel.current)
      onCreated(channel.current)
    } catch (error) {
      toast.apiError(t('Could not finish setting up the Bot. Retry to continue.'), error)
      setBusy(false)
    } finally {
      creating.current = false
    }
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        void create()
      }}
    >
      <BotIdentityFields
        name={name}
        onNameChange={setName}
        avatar={avatar}
        onAvatarChange={setAvatar}
        background={background}
        onBackgroundChange={setBackground}
        busy={busy}
        identityLocked={Boolean(createdBot)}
        disabled={loading || vps.missing}
        submitLabel={createdBot ? t('Retry setup') : t('Create')}
      >
        {vps.picker}
        <div className="space-y-1.5">
          <label className="flex w-fit cursor-pointer items-center gap-2 text-[13px] text-secondary">
            <Checkbox
              checked={!engine && coordinate}
              onCheckedChange={(checked) => setCoordinate(checked)}
              disabled={busy || Boolean(createdBot) || Boolean(engine)}
              aria-describedby="bot-coordination-description"
            />
            {t('Help me coordinate work')}
          </label>
          <p
            id="bot-coordination-description"
            aria-live="polite"
            className="pl-6 text-[12px] leading-4 text-secondary"
          >
            {engine
              ? t(
                  'Coordination setup is unavailable with Mexerica Engine. You can create the Bot without it.',
                )
              : t(
                  'If checked, the Bot asks what to coordinate and gets instructions to delegate and follow up. Otherwise, it asks how it can help.',
                )}
          </p>
        </div>
        {publicBots && (
          <PublicBotField
            checked={isPublic}
            onChange={setIsPublic}
            disabled={busy || Boolean(createdBot)}
          />
        )}
        <div className="space-y-1">
          <h2 className="text-[13px] font-medium text-main">{t('Choose your mascot')}</h2>
          <p className="text-[12px] leading-4 text-secondary">
            {t(
              'The mascot sets the look. For a ready-made role and instructions, choose “Start from a template”.',
            )}
          </p>
        </div>
      </BotIdentityFields>
    </form>
  )
}
