import { ArrowRight, Clapperboard, X } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { VideoReview } from '../video-review/VideoReview'

import { EditFields, ProjectFile } from './EditFields'
import { ExportMotion } from './ExportMotion'
import { LocalMedia } from './LocalMedia'
import { motionEffects } from './media/effects'
import { Preview, Storyboard } from './Preview'
import { example, latestScript, motionRequest, scenes } from './script'

import type { AgentPersistedMessage } from '../../api'
import type { ReviewPlayback } from '../video-review/frames'
import type { MotionPlan, RequestKind } from './script'

type Props = {
  projects?: React.ReactNode
  selected?: string
  clearSelection: () => void
  bot: string
  messages: AgentPersistedMessage[]
  active: boolean
  close: () => void
  insert: (text: string, paths?: string[]) => void
}

export default function MotionStudio(props: Props) {
  const { bot, messages, active, close, insert, selected, clearSelection, projects } = props
  const proposal = useMemo(() => latestScript(messages, bot, selected), [messages, bot, selected])
  const [applied, setApplied] = useState<string>()
  const [plan, setPlan] = useState(example)
  const [draft, setDraft] = useState<MotionPlan>()
  const [prior, setPrior] = useState<MotionPlan>()
  const [revision, setRevision] = useState({ current: 1, prior: 1 })
  const [before, setBefore] = useState(false)
  const [step, setStep] = useState(0)
  const [scene, setScene] = useState(0)
  const [photo, setPhoto] = useState<{ image: HTMLImageElement; name: string }>()
  const [audio, setAudio] = useState<File>()
  const [enabled, setEnabled] = useState(false)
  const playback = useRef<ReviewPlayback>(null)
  const current = step === 2 && before && prior ? prior : plan
  const offered = proposal && (selected || proposal.id !== applied) ? proposal : null
  const sound = useMemo(
    () => audio ?? (enabled ? motionEffects(current.segundos) : undefined),
    [audio, enabled, current.segundos],
  )
  const film = { plan: current, image: photo?.image, sound }
  const steps = [t('Direction'), t('Scenes'), t('Edit'), t('Audio'), t('Export')]

  if (!active) return null
  function revise(next: MotionPlan) {
    const changedScene = scenes.findIndex((key) => current[key] !== next[key])

    if (changedScene !== -1) setScene(changedScene)
    setDraft(undefined)
    setPrior(current)
    setRevision({
      current: revision.current + 1,
      prior: before ? revision.prior : revision.current,
    })
    setPlan(next)
    setBefore(false)
  }

  function setSceneAndEdit(index: number) {
    setScene(index)
    setStep(2)
  }
  function ask(kind: RequestKind) {
    insert(motionRequest(kind, current))
    close()
  }

  return (
    <aside
      aria-label={t('Video studio')}
      data-motion-studio=""
      className="absolute inset-0 z-10 flex min-h-0 flex-col gap-3 bg-surface-panel p-4 text-[13px] text-main @[820px]/channel:static @[820px]/channel:w-[52%] @[820px]/channel:max-w-[680px] @[820px]/channel:shrink-0"
    >
      <div className="flex items-center gap-2">
        <Clapperboard size={18} className="text-secondary" />
        <h2 className="text-[15px] font-semibold">{t('Video studio')}</h2>
        <span dir="ltr" className="ms-auto text-xs text-tertiary">
          9:16 · {current.segundos} s
        </span>
        <IconButton icon={<X />} label={t('Close')} onClick={close} />
      </div>
      <nav className="flex flex-wrap gap-1" aria-label={t('Video studio')}>
        {steps.map((label, i) => (
          <Button
            size="sm"
            variant={step === i ? 'secondary' : 'ghost'}
            key={label}
            aria-current={step === i ? 'step' : undefined}
            onClick={() => {
              setBefore(false)
              setStep(i)
            }}
          >
            {label}
          </Button>
        ))}
      </nav>
      <div key={step} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-1 pb-3 scrollbar-thin">
        {projects && step === 0 && projects}
        {offered && (
          <div className="space-y-2 rounded-xl bg-surface-raised p-3">
            <p role="status" className="font-medium">
              {t('A new script is ready to review.')}
            </p>
            <p className="break-words text-xs text-secondary" dir="auto">
              {offered.plan.marca} · {offered.plan.versao} · {offered.plan.segundos} s<br />
              {[offered.plan.titulo, offered.plan.destaque, offered.plan.final].join(' / ')}
            </p>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                revise(offered.plan)
                setApplied(offered.id)
                clearSelection()
                setStep(0)
              }}
            >
              {t('Apply script')}
            </Button>
          </div>
        )}
        {step === 0 && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[18px] font-semibold">{t('Choose a direction')}</h3>
              <span className="text-xs text-tertiary">
                {current.marca === example.marca && !photo ? `${t('Example')} · ` : ''}
                {current.marca}
              </span>
            </div>
            <Storyboard
              {...film}
              choose={(versao) => {
                if (versao !== current.versao) revise({ ...current, versao })
                setStep(1)
              }}
              edit={setSceneAndEdit}
            />
            <LocalMedia photo={photo} pickPhoto={setPhoto} />
            <div className="flex flex-wrap gap-2">
              <ProjectFile load={revise} />
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  revise(example)
                  setPhoto(undefined)
                }}
              >
                {t('Use example')}
              </Button>
            </div>
          </>
        )}
        {step === 1 && (
          <>
            <h3 className="break-words text-[18px] font-semibold">
              {current.marca} · {current.versao}
            </h3>
            <Storyboard {...film} edit={setSceneAndEdit} />
            <LocalMedia photo={photo} pickPhoto={setPhoto} />
            <Button variant="secondary" size="sm" onClick={() => ask('editar')}>
              {t('Ask the Bot')}
            </Button>
          </>
        )}
        {step === 2 && (
          <>
            {prior && (
              <div className="flex gap-1">
                <Button
                  size="xs"
                  variant={before ? 'secondary' : 'ghost'}
                  aria-pressed={before}
                  onClick={() => setBefore(true)}
                >
                  {t('Before')}
                </Button>
                <Button
                  size="xs"
                  variant={!before ? 'secondary' : 'ghost'}
                  aria-pressed={!before}
                  onClick={() => setBefore(false)}
                >
                  {t('After')}
                </Button>
              </div>
            )}
            <Preview
              key={scene}
              {...film}
              start={scene}
              playback={playback}
              reviewVersion={`${t('Version')} ${before ? revision.prior : revision.current}`}
            />
            <VideoReview
              name={current.marca}
              playback={playback}
              append={insert}
              onAdded={close}
              canCapture
            />
            <EditFields
              draft={before ? current : (draft ?? plan)}
              setDraft={setDraft}
              plan={plan}
              readOnly={before}
              revise={revise}
              ask={() => ask('editar')}
            />
          </>
        )}
        {step === 3 && (
          <>
            <Preview
              key={audio ? audio.name + String(audio.lastModified) : String(enabled)}
              {...film}
              compact
            />
            <div className="flex items-center gap-2">
              <Switch
                checked={enabled && !audio}
                disabled={Boolean(audio)}
                onChange={setEnabled}
                label={t('Sound effects')}
              />
              {t('Sound effects')} · GOMO
            </div>
            <LocalMedia audio={audio} pickAudio={setAudio} />
            <div className="space-y-2 rounded-xl bg-surface-sheet p-3">
              <h3 className="font-semibold">{t('Ask the Bot')}</h3>
              <p className="text-xs text-secondary">
                {t('Edit the draft before sending. Generation may use credits.')}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => ask('voz')}>
                  {t('Voice')} · ElevenLabs
                </Button>
                <Button size="sm" variant="secondary" onClick={() => ask('trilha')}>
                  {t('Music')} · ElevenLabs
                </Button>
                <Button size="sm" variant="secondary" onClick={() => ask('efeito')}>
                  {t('Sound effects')} · ElevenLabs
                </Button>
                <Button size="sm" variant="secondary" onClick={() => ask('filmar')}>
                  {t('Video')} · fal.ai
                </Button>
              </div>
            </div>
          </>
        )}
        {step === 4 && <ExportMotion {...film} />}
      </div>
      <div className="flex items-center gap-3">
        <p className="flex-1 text-xs text-tertiary">{t('The studio only uses local files.')}</p>
        {step > 0 && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setBefore(false)
              setStep(step - 1)
            }}
          >
            {t('Back')}
          </Button>
        )}
        {step > 0 && step < 4 && (
          <Button
            size="sm"
            onClick={() => {
              setBefore(false)
              setStep(step + 1)
            }}
          >
            {steps[step + 1]}
            <ArrowRight size={15} className="rtl:rotate-180" />
          </Button>
        )}
      </div>
    </aside>
  )
}
