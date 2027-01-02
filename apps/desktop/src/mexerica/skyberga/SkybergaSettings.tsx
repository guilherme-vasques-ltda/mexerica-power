// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 312] -- Every switch of Skyberga, in one page. */
import { useContext, useEffect, useRef, useState } from 'react'

import { Switch } from '../../components/ui/Switch'
import { pcPanel } from './pc.ts'
import { MexeriquinhaImage } from '../MexeriquinhaImage'
import { SettingsCard, SettingsRow } from '../voice/SettingsCard'

import { testWithConsent } from './bridge.ts'
import { sky, skyLanguage } from './copy.ts'
import { aiChoiceWords } from './ai-choice-copy.ts'
import { AiChoice } from './AiChoice'
import { watchSettingLabel } from '../../../../../packages/skyberga/src/watch-settings-copy.ts'
import { settingsDestination } from './desktop-bridge.ts'
import { reuseField } from './jev-view.ts'
import { JevSource } from './JevSource'
import { InstalledSettings } from './installed-settings.ts'
import { desktopFeatures } from '../../../../../packages/skyberga/src/release.ts'
import { EngineCard } from './EngineCard'
import { LiveSettings } from './LiveSettings'
import { NotesList } from './notes/NotesList'
import { ProtectedApps } from './ProtectedApps'
import { QuickSettings } from './QuickSettings'
import { SavedList } from './saved/SavedList'
import { Shortcuts } from './Shortcuts'
import { useVoiceRefresh } from './useVoiceRefresh.ts'

import type {
  JevKeySource,
  SkybergaSettingsBridge,
  SkybergaSettingsPatch,
  SkybergaSettingsState,
} from './bridge.ts'
import type { SkyKey } from './copy.ts'
import type { SkybergaNotesBridge } from '../../../shared/mexerica/skyberga-notes.ts'
import type { SkybergaSavedBridge } from '../../../shared/mexerica/skyberga-saved/messages.ts'

type Toggle = 'enabled' | 'allowAct' | 'listenWhilePointing'

const TOGGLES: { key: Toggle; label: SkyKey; description: SkyKey }[] = [
  {
    key: 'enabled',
    label: 'Use Skyberga on this Mac',
    description: 'Turns on the floating panel and the pointing shortcut.',
  },
  {
    key: 'allowAct',
    label: 'Allow the modes that act',
    description:
      'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.',
  },
  {
    key: 'listenWhilePointing',
    label: 'Listen while you point',
    description:
      'With the shortcut held, what you say becomes the text of the question. Nothing is sent before you check it.',
  },
]

function Header() {
  return (
    <header className="flex items-center gap-3">
      <span className="flex size-[52px] shrink-0 items-center justify-center rounded-full bg-avatar-sand">
        <MexeriquinhaImage
          art="berga"
          state="livre"
          size={52}
          className="size-[52px] object-contain"
        />
      </span>
      <div>
        <h1 className="text-[17px] font-bold text-main">{sky('Skyberga')}</h1>
        <p className="mt-0.5 text-[12.5px] text-secondary">
          {sky(
            pcPanel
              ? 'Acts for you on this Mac, in the app in front or in the background. You are always in control.'
              : 'Shows on your screen where to click and, if you allow it, acts for you on this Mac. You are always in control.',
          )}
        </p>
      </div>
    </header>
  )
}

/** The installed Desktop calls each provider with the person's own key: no Mexerica Cloud yet. */
const DESKTOP_SOURCES = ['byok', 'gemini', 'openai', 'openrouter'] as const

type SettingsProps = {
  bridge: SkybergaSettingsBridge
  saved?: SkybergaSavedBridge
  notes?: SkybergaNotesBridge
  initial?: SkybergaSettingsState
}
export function SkybergaSettings({ bridge, saved: requests, notes, initial }: SettingsProps) {
  const [settings, setSettings] = useState<SkybergaSettingsState | null>(initial ?? null)
  const installed = useContext(InstalledSettings)
  const [problem, setProblem] = useState<SkyKey | null>(null)
  const given = initial !== undefined
  const revision = useRef(0)
  const [part] = useState(settingsDestination)

  useEffect(() => {
    if (settings && (part === 'jev' || part === 'protectedApps' || part === 'live'))
      document.getElementById(`skyberga-${part}`)?.scrollIntoView({ block: 'start' })
  }, [settings, part])

  useEffect(() => {
    if (given) return
    let live = true

    bridge.load().then(
      (loaded) => {
        if (live) setSettings(loaded)
      },
      () => {
        if (live) setProblem('I could not load these settings.')
      },
    )

    return () => {
      live = false
    }
  }, [bridge, given])

  useVoiceRefresh(bridge, revision, setSettings)

  function save(patch: SkybergaSettingsPatch) {
    const request = ++revision.current

    bridge.update(patch).then(
      (saved) => {
        if (request !== revision.current) return
        setProblem(null)
        setSettings(saved)
      },
      () => {
        if (request === revision.current) setProblem('I could not save that. Nothing changed.')
      },
    )
  }

  if (!settings)
    return (
      <p role={problem ? 'alert' : 'status'} className="text-[13px] text-secondary">
        {sky(problem ?? 'Loading…')}
      </p>
    )
  const off = !settings.enabled
  const watchLabel = watchSettingLabel(skyLanguage())
  const askKey = (source: JevKeySource) => {
    const request = ++revision.current

    return (source === 'byok' ? bridge.openKeyPrompt() : bridge.openKeyPrompt(source)).then(
      (result) => {
        if (request === revision.current) setSettings(result.settings)

        return result.saved
      },
    )
  }

  return (
    <div className="max-w-[760px] font-sans">
      <Header />
      {problem && (
        <p role="alert" className="mt-4 text-[12.5px] font-semibold text-status-danger">
          {sky(problem)}
        </p>
      )}
      {requests && <SavedList bridge={requests} arrived={part === 'saved'} />}
      {notes && <NotesList bridge={notes} />}
      {settings.windowWatch !== undefined && (
        <SettingsCard title={watchLabel}>
          <SettingsRow
            label={watchLabel}
            control={
              <Switch
                checked={settings.windowWatch}
                disabled={off}
                label={watchLabel}
                onChange={(windowWatch) => save({ windowWatch })}
              />
            }
          />
        </SettingsCard>
      )}
      {settings.planningAi && (
        <SettingsCard title={aiChoiceWords(skyLanguage()).label}>
          <AiChoice
            state={settings.planningAi}
            disabled={off}
            onChoose={(planningPreference) => save({ planningPreference })}
          />
        </SettingsCard>
      )}
      <SettingsCard title={sky('General')}>
        {TOGGLES.filter(
          ({ key }) =>
            key === 'enabled' ||
            (!pcPanel && (!installed || (key === 'allowAct' && desktopFeatures.act))),
        ).map(({ key, label, description }) => (
          <SettingsRow
            key={key}
            label={sky(label)}
            description={pcPanel ? undefined : sky(description)}
            muted={off && key !== 'enabled'}
            control={
              <Switch
                checked={settings[key]}
                disabled={off && key !== 'enabled'}
                label={sky(label)}
                onChange={(next) => save({ [key]: next })}
              />
            }
          />
        ))}
        {settings.menuBar !== undefined && (
          <SettingsRow
            label={sky('Show in the menu bar')}
            description={sky('What it is doing and its main choices, beside the clock.')}
            muted={off}
            control={
              <Switch
                checked={settings.menuBar}
                disabled={off}
                label={sky('Show in the menu bar')}
                onChange={(menuBar) => save({ menuBar })}
              />
            }
          />
        )}
        {settings.cornerBrowser !== undefined && (
          <SettingsRow
            label={sky('Corner browser')}
            muted={off}
            control={
              <Switch
                checked={settings.cornerBrowser}
                disabled={off}
                label={sky('Corner browser')}
                onChange={(cornerBrowser) => save({ cornerBrowser })}
              />
            }
          />
        )}
      </SettingsCard>
      {bridge.engine && <EngineCard engine={bridge.engine} />}
      <Shortcuts settings={settings} off={off} save={save} />
      {!pcPanel && (
        <>
          <div id="skyberga-protectedApps" />
          <SettingsCard
            title={sky('Protected apps')}
            footer={sky(
              'In these apps Skyberga does not read the screen, point or act, in any mode.',
            )}
          >
            <ProtectedApps
              mandatory={settings.mandatoryApps}
              userApps={settings.userApps}
              disabled={off}
              onPick={bridge.pickApp}
              onChange={(userApps) => save({ userApps })}
            />
          </SettingsCard>
          {(!installed || desktopFeatures.jev) && (
            <>
              <div id="skyberga-jev" />
              <SettingsCard
                title={sky('Quick decisions (Jev)')}
                footer={sky('Helps Skyberga choose between similar buttons on the screen.')}
              >
                <JevSource
                  settings={settings}
                  sources={installed ? DESKTOP_SOURCES : undefined}
                  disabled={off}
                  onSource={(source) => save({ source })}
                  onOpenRouterModel={(openrouterModel) => save({ openrouterModel })}
                  onConsent={(consent) => save({ consent })}
                  onAskKey={askKey}
                  onReuse={(source, on) => save({ [reuseField(source)]: on })}
                  onTest={(source) => testWithConsent(bridge, settings, source)}
                />
              </SettingsCard>
            </>
          )}
        </>
      )}
      {(!pcPanel || settings.windowsLive) && (!installed || desktopFeatures.live) && (
        <>
          <div id="skyberga-live" />
          <LiveSettings
            settings={settings}
            disabled={off}
            onSave={save}
            onAskKey={async (provider) => {
              if (off || !bridge.openLiveKeyPrompt) return false
              const request = ++revision.current
              const result = await bridge.openLiveKeyPrompt(provider)

              if (request === revision.current) setSettings(result.settings)

              return result.saved
            }}
          />
        </>
      )}
      {!pcPanel && <QuickSettings settings={settings} disabled={off} onSave={save} />}
    </div>
  )
}
