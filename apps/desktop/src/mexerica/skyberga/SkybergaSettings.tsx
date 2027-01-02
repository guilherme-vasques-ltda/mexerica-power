// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { useContext, useEffect, useRef, useState } from 'react'

import { desktopFeatures } from '../../../../../packages/skyberga/src/release.ts'
import { MexeriquinhaImage } from '../MexeriquinhaImage'
import { findOf, SettingsFind } from '../voice/settings-find.ts'
import { SettingsCard } from '../voice/SettingsCard'

import { aiChoiceWords } from './ai-choice-copy.ts'
import { AiChoice } from './AiChoice'
import { testWithConsent } from './bridge.ts'
import { sky, skyLanguage } from './copy.ts'
import { settingsDestination } from './desktop-bridge.ts'
import { EngineCard } from './EngineCard'
import { GeneralSettings } from './GeneralSettings'
import { InstalledSettings } from './installed-settings.ts'
import { reuseField } from './jev-view.ts'
import { JevSource } from './JevSource'
import { LiveSettings } from './LiveSettings'
import { NotesList } from './notes/NotesList'
import { pcPanel } from './pc.ts'
import { PrivacySettings } from './PrivacySettings'
import { QuickRows } from './QuickRows'
import { SavedList } from './saved/SavedList'
import { SECTION_OF, SECTIONS } from './settings-sections.ts'
import { SettingsNav } from './SettingsNav'
import { SettingsPanel } from './SettingsPanel'
import { SwitchRow } from './SwitchRow'
import { useVoiceRefresh } from './useVoiceRefresh.ts'

import type { ReactNode } from 'react'
import type { SkybergaNotesBridge } from '../../../shared/mexerica/skyberga-notes.ts'
import type { SkybergaSavedBridge } from '../../../shared/mexerica/skyberga-saved/messages.ts'
import type {
  JevKeySource,
  SkybergaSettingsBridge,
  SkybergaSettingsPatch,
  SkybergaSettingsState,
} from './bridge.ts'
import type { SkyKey } from './copy.ts'
import type { SectionId } from './settings-sections.ts'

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
/** The names a person may look for to get to their own key. */
const PROVIDERS = ['TypeSafe', 'Gemini', 'Google', 'OpenAI', 'OpenRouter']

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
  const [picked, setPicked] = useState<SectionId | null>(part ? SECTION_OF[part] : null)
  const [typed, setTyped] = useState('')
  const top = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (settings && part)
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
  const find = findOf(typed)
  const askKey = (source: JevKeySource) => {
    const request = ++revision.current

    return (source === 'byok' ? bridge.openKeyPrompt() : bridge.openKeyPrompt(source)).then(
      (result) => {
        if (request === revision.current) setSettings(result.settings)

        return result.saved
      },
    )
  }
  const jev = !pcPanel && (!installed || desktopFeatures.jev)
  const live = (!pcPanel || settings.windowsLive) && (!installed || desktopFeatures.live)

  const content: Record<SectionId, ReactNode> = {
    ai: (settings.planningAi || jev) && (
      <>
        {settings.planningAi && (
          <SettingsCard title={aiChoiceWords(skyLanguage()).label}>
            <div className="px-4 py-3">
              <AiChoice
                state={settings.planningAi}
                disabled={off}
                onChoose={(planningPreference) => save({ planningPreference })}
              />
            </div>
          </SettingsCard>
        )}
        {jev && (
          <div id="skyberga-jev">
            <SettingsCard
              title={sky('Quick decisions (Jev)')}
              footer={sky('Helps Skyberga choose between similar buttons on the screen.')}
              also={PROVIDERS}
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
          </div>
        )}
      </>
    ),
    voice: (!pcPanel || live) && (
      <>
        {!pcPanel && (
          <SettingsCard>
            <QuickRows
              only={['voiceLocal', 'voiceContinuous', 'spokenReply', 'quietMusic', 'words']}
              settings={settings}
              disabled={off}
              onSave={save}
            />
            {!installed && (
              <SwitchRow
                label={sky('Listen while you point')}
                description={sky(
                  'With the shortcut held, what you say becomes the text of the question. Nothing is sent before you check it.',
                )}
                checked={settings.listenWhilePointing}
                off={off}
                onChange={(listenWhilePointing) => save({ listenWhilePointing })}
              />
            )}
          </SettingsCard>
        )}
        {live && (
          <div id="skyberga-live">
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
          </div>
        )}
      </>
    ),
    general: <GeneralSettings settings={settings} off={off} save={save} />,
    skills: !pcPanel && (
      <>
        <SettingsCard>
          <QuickRows only={['saved']} settings={settings} disabled={off} onSave={save} />
        </SettingsCard>
        {requests && <SavedList bridge={requests} arrived={part === 'saved'} />}
        {notes && <NotesList bridge={notes} />}
      </>
    ),
    privacy: !pcPanel && (
      <PrivacySettings settings={settings} off={off} save={save} onPick={bridge.pickApp} />
    ),
    about: bridge.engine && <EngineCard engine={bridge.engine} />,
  }
  const sections = (Object.keys(SECTIONS) as SectionId[]).filter((id) => Boolean(content[id]))
  // With Skyberga off, the page opens where it is turned on.
  const start = picked ?? (off ? 'general' : 'ai')
  const at = sections.includes(start) ? start : 'general'
  const look = (next: string) => {
    setTyped(next)
    top.current?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <div className="@container max-w-[960px] font-sans">
      <div ref={top}>
        <Header />
        {problem && (
          <p role="alert" className="mt-4 text-[12.5px] font-semibold text-status-danger">
            {sky(problem)}
          </p>
        )}
      </div>
      <div className="mt-6 flex flex-col gap-6 @[600px]:flex-row">
        <SettingsNav
          sections={sections}
          at={find === null ? at : null}
          typed={typed}
          onType={look}
          onPick={(section) => {
            setPicked(section)
            look('')
          }}
        />
        <div className="group/found min-w-0 flex-1">
          <SettingsFind.Provider value={find}>
            {sections.map((id) => (
              <SettingsPanel key={id} id={id} open={id === at}>
                {content[id]}
              </SettingsPanel>
            ))}
          </SettingsFind.Provider>
          <p
            role="status"
            className={clsx(
              'hidden text-[13px] text-secondary',
              find !== null && 'group-[:not(:has([data-found]))]/found:block',
            )}
          >
            {find !== null && sky('No setting matches “{q}”.', { q: typed.trim() })}
          </p>
        </div>
      </div>
    </div>
  )
}
