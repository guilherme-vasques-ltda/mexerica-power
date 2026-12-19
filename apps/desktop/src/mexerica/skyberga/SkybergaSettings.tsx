import { useContext, useEffect, useRef, useState } from 'react'

import { Switch } from '../../components/ui/Switch'
import { MexeriquinhaImage } from '../MexeriquinhaImage'
import { SettingsCard, SettingsRow } from '../voice/SettingsCard'

import { testWithConsent } from './bridge.ts'
import { sky } from './copy.ts'
import { settingsDestination } from './desktop-bridge.ts'
import { reuseField } from './jev-view.ts'
import { JevSource } from './JevSource'
import { OwnJevSettings } from './OwnJevSettings'
import { InstalledSettings } from './installed-settings.ts'
import { desktopFeatures } from '../../../../../packages/skyberga/src/release.ts'
import { EngineCard } from './EngineCard'
import { LiveSettings } from './LiveSettings'
import { ProtectedApps } from './ProtectedApps'
import { QuickSettings } from './QuickSettings'
import { ShortcutKeys, ShortcutRecorder } from './ShortcutRecorder'

import type {
  JevKeySource,
  SkybergaSettingsBridge,
  SkybergaSettingsPatch,
  SkybergaSettingsState,
} from './bridge.ts'
import type { SkyKey } from './copy.ts'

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
      'Off, Skyberga only shows. On, you can choose Background or Act in a session, and turning Live on switches it to Act. Sessions start in Show me.',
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
            'Shows on your screen where to click and, if you allow it, acts for you on this Mac. You are always in control.',
          )}
        </p>
      </div>
    </header>
  )
}

function Shortcuts({
  settings,
  off,
  save,
}: {
  settings: SkybergaSettingsState
  off: boolean
  save: (patch: SkybergaSettingsPatch) => void
}) {
  const point = { combo: settings.shortcuts.pointAndAsk, name: sky('Point and Ask') }
  const focus = { combo: settings.shortcuts.focusHud, name: sky('Bring focus to Skyberga') }

  return (
    <SettingsCard
      title={sky('Shortcuts')}
      footer={sky('Combinations with Control + Option are not accepted: they belong to VoiceOver.')}
    >
      <SettingsRow
        label={point.name}
        description={sky('Hold the keys, point, and release.')}
        muted={off}
        control={
          <ShortcutRecorder
            {...point}
            others={[focus]}
            disabled={off}
            onSave={(combo) => save({ shortcuts: { pointAndAsk: combo } })}
          />
        }
      />
      <SettingsRow
        label={focus.name}
        description={sky('Puts the keyboard in the panel: on the approval card, if there is one.')}
        muted={off}
        control={
          <ShortcutRecorder
            {...focus}
            others={[point]}
            disabled={off}
            onSave={(combo) => save({ shortcuts: { focusHud: combo } })}
          />
        }
      />
      <SettingsRow
        label={sky('Stop everything')}
        description={sky('Esc twice, from any app. This one is fixed.')}
        muted={off}
        control={
          <span className="flex items-center gap-2">
            <ShortcutKeys combo="esc" />
            <ShortcutKeys combo="esc" />
          </span>
        }
      />
    </SettingsCard>
  )
}

type SettingsProps = {
  bridge: SkybergaSettingsBridge
  initial?: SkybergaSettingsState
}
export function SkybergaSettings({ bridge, initial }: SettingsProps) {
  const [settings, setSettings] = useState<SkybergaSettingsState | null>(initial ?? null)
  const installed = useContext(InstalledSettings)
  const [problem, setProblem] = useState<SkyKey | null>(null)
  const given = initial !== undefined
  const revision = useRef(0)

  useEffect(() => {
    const part = settings ? settingsDestination() : null

    if (part === 'jev' || part === 'protectedApps' || part === 'live')
      document.getElementById(`skyberga-${part}`)?.scrollIntoView({ block: 'start' })
  }, [settings])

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
      <SettingsCard title={sky('General')}>
        {TOGGLES.filter(
          ({ key }) =>
            !installed || key === 'enabled' || (key === 'allowAct' && desktopFeatures.act),
        ).map(({ key, label, description }) => (
          <SettingsRow
            key={key}
            label={sky(label)}
            description={sky(description)}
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
      </SettingsCard>
      {bridge.engine && <EngineCard engine={bridge.engine} />}
      <Shortcuts settings={settings} off={off} save={save} />
      <div id="skyberga-protectedApps" />
      <SettingsCard
        title={sky('Protected apps')}
        footer={sky('In these apps Skyberga does not read the screen, point or act, in any mode.')}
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
            footer={sky(
              'Jev only breaks ties between similar targets. It can ask for more care or abstain, but never allow what is forbidden. Without your permission above, Skyberga decides only with what this Mac resolves.',
            )}
          >
            {installed ? (
              <OwnJevSettings
                ready={settings.keySaved}
                consent={settings.decision.consent}
                disabled={off}
                manage={() => askKey('byok')}
                allow={(consent) => save({ consent })}
              />
            ) : (
              <JevSource
                settings={settings}
                disabled={off}
                onSource={(source) => save({ source })}
                onOpenRouterModel={(openrouterModel) => save({ openrouterModel })}
                onConsent={(consent) => save({ consent })}
                onAskKey={askKey}
                onReuse={(source, on) => save({ [reuseField(source)]: on })}
                onTest={(source) => testWithConsent(bridge, settings, source)}
              />
            )}
          </SettingsCard>
        </>
      )}
      {(!installed || desktopFeatures.live) && (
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
      <QuickSettings settings={settings} disabled={off} onSave={save} />
    </div>
  )
}
