import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'

import { pulsoCopy } from './art/pulso'
import { BrandFields } from './BrandFields'
import { CutExport } from './CutExport'
import { CutFiles, OpenCut } from './CutFiles'
import { CutPlan } from './CutPlan'
import { CutReviewPlayer } from './CutReviewPlayer'
import { Timing } from './Timing'
import { cleanTemplateText, copyLimits } from './launch'
import { Aspect, EventFields } from './LaunchControls'
import { materials, productionRequest } from './production'
import { reviewKey } from '../video-review/reviewStore'
import { ScenePicker } from './ScenePicker'
import { SambaFields } from './SambaFields'
import { useCut } from './useCut'
import { useCutEdits } from './useCutEdits'

import type { Project } from './production'
import type { WorkingCut } from './revision'

export function CutStudio({
  scope,
  sync,
  onBusy,
  project,
  change,
  load,
  insert,
  back,
  active,
}: {
  scope: string
  active: boolean
  project: WorkingCut
  sync: (snapshot: WorkingCut) => void
  onBusy: (value: boolean) => void
  change: (p: Project) => void
  load: (p: Project) => void
  insert: (text: string, paths?: string[]) => void
  back: () => void
}) {
  const panel = useRef<HTMLDivElement>(null)
  const [step, setStep] = useState(0)
  const [scene, select] = useState(0)
  const [jump, seek] = useState({ at: 0, key: 0 })
  const [recording, busy] = useState(false)
  const editor = useCutEdits(project, sync)
  const { levels, plan, invalid, launch, evento, marca, formato } = editor
  const { edits, setEdits, values, timing, boards } = editor
  const state = useCut(project, levels)
  const cut = state?.cut
  const shot = plan.cenas[scene]

  useEffect(() => {
    onBusy(recording)
  }, [recording, onBusy])
  const editable = plan.estilo !== 'pulso' || Object.hasOwn(pulsoCopy, shot.id)
  const tabs = [t('Scenes'), launch ? t('Event') : t('Media'), t('Audio'), t('Plan'), t('Export')]

  function ask(cmd: string, asset?: string) {
    insert(productionRequest(cmd, plan, shot.id, asset))
  }

  return (
    <>
      <nav className="flex flex-wrap gap-1" aria-label={t('Video studio')}>
        {tabs.map((text, i) => (
          <Button
            size="sm"
            key={text}
            disabled={recording || (invalid && i !== step)}
            aria-pressed={i === step}
            variant={i === step ? 'secondary' : 'ghost'}
            onClick={() => {
              panel.current?.scrollTo(0, 0)
              setStep(i)
            }}
          >
            {text}
          </Button>
        ))}
        {(launch || plan.estilo === 'encaixe') && (
          <Aspect value={formato} choose={editor.orient} disabled={recording} />
        )}
      </nav>
      <div
        className={
          'min-h-0 flex-1 space-y-3 overflow-y-auto px-1 pb-2 scrollbar-thin ' +
          (plan.estilo === 'samba' && step === 0 && cut && !cut.missing.length
            ? '@[530px]/studio:grid @[530px]/studio:grid-cols-[42%_1fr] @[530px]/studio:items-start @[530px]/studio:gap-4 @[530px]/studio:space-y-0'
            : '')
        }
        ref={panel}
        data-motion-production=""
      >
        {!state ? (
          <p role="status">{t('Loading…')}</p>
        ) : !cut ? (
          <Button size="sm" variant="secondary" onClick={() => change({ ...project })}>
            {t('Retry')}
          </Button>
        ) : (
          <>
            {cut.missing.length > 0 && (
              <p className="break-words text-xs text-secondary">
                {t('Missing')} · {cut.missing.map((a) => a.id).join(', ')}
              </p>
            )}
            {active && !recording && step !== 3 && (
              <CutReviewPlayer
                review={reviewKey(scope, 'cut')}
                scene={scene}
                before={step === 0 ? project.plan : undefined}
                cut={cut}
                plan={plan}
                jump={jump}
                onScene={select}
                append={insert}
              />
            )}
          </>
        )}
        {step === 0 && (
          <div className="min-w-0 space-y-3">
            <ScenePicker
              plan={plan}
              scene={scene}
              select={select}
              seek={(at) => seek({ key: jump.key + 1, at })}
            />
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 dir="auto" className="break-words text-[15px] font-semibold">
                  {shot.objetivo}
                </h3>
                <span dir="ltr" className="text-xs tabular-nums text-tertiary">
                  {shot.inicio} – {shot.fim} s
                </span>
              </div>
              {shot.fala && (
                <p dir="auto" className="text-secondary">
                  {shot.fala}
                </p>
              )}
              {plan.estilo === 'dados' && (
                <label className="flex items-center gap-2 text-xs">
                  {t('Number')}
                  <input
                    type="number"
                    className={`${fieldClass} h-9`}
                    min="0"
                    max="1000000000"
                    value={shot.valor}
                    onChange={(e) =>
                      editor.setValues(
                        new Map(values).set(
                          shot.id,
                          Math.min(1e9, Math.max(0, Number(e.target.value))),
                        ),
                      )
                    }
                  />
                </label>
              )}
              {plan.estilo === 'samba' ? (
                <SambaFields
                  shot={shot}
                  seek={(at) => seek({ key: jump.key + 1, at })}
                  update={(value) => setEdits(new Map(edits).set(shot.id, value))}
                />
              ) : (
                editable && (
                  <label className="flex items-center gap-2 text-xs">
                    {t('Text')}
                    <input
                      className={`${fieldClass} h-9`}
                      maxLength={launch ? copyLimits[shot.id] : plan.estilo ? 50 : 160}
                      required={launch}
                      onBlur={() => {
                        if (launch && !shot.texto.trim()) {
                          const next = new Map(edits)

                          next.delete(shot.id)
                          setEdits(next)
                        }
                      }}
                      value={shot.texto}
                      onChange={(event) =>
                        setEdits(
                          new Map(edits).set(
                            shot.id,
                            launch ? cleanTemplateText(event.target.value) : event.target.value,
                          ),
                        )
                      }
                    />
                  </label>
                )
              )}
              {(!plan.estilo || plan.estilo === 'samba') && (
                <Timing
                  key={shot.id}
                  board={(value) => editor.board(shot.id, value)}
                  shot={shot}
                  plan={plan}
                  next={plan.cenas[scene + 1]}
                  cut={cut}
                  change={(value) => editor.direct(shot.id, value)}
                  seek={(at) => seek({ key: jump.key + 1, at })}
                />
              )}
              <div className="flex items-center gap-1">
                <Button
                  size="sm"
                  disabled={invalid}
                  variant="secondary"
                  onClick={() => ask('editar')}
                >
                  {t('Ask the Bot')}
                </Button>
                {(edits.has(shot.id) ||
                  values.has(shot.id) ||
                  boards.has(shot.id) ||
                  timing.has(shot.id)) && (
                  <Button variant="ghost" size="sm" onClick={() => editor.resetScene(shot.id)}>
                    {t('Reset')}
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
        {step === 1 && evento && (
          <EventFields
            value={evento}
            fallback={project.plan.evento ?? evento}
            reply={plan.cenas.find((c) => c.id === 'resposta')?.texto}
            changeReply={(reply) => setEdits(new Map(edits).set('resposta', reply))}
            change={(next, at) => {
              editor.setEvent(next)
              if (jump.at !== at) seek({ key: jump.key + 1, at })
            }}
          />
        )}
        {step === 1 && marca && <BrandFields brand={marca} change={editor.setBrand} />}
        {((step === 1 && !launch) || step === 2) && (
          <CutFiles
            project={project}
            change={change}
            audio={step === 2}
            levels={levels}
            level={(id, v) => {
              if (!launch && plan.estilo !== 'samba')
                return editor.adjust(new Map(levels).set(id, v))
              const faixas = project.plan.faixas.map((c) => (c.id === id ? { ...c, ganho: v } : c))

              change({ ...project, plan: { ...project.plan, faixas } })
            }}
            ask={ask}
          />
        )}
        {step === 3 && (
          <CutPlan
            plan={plan}
            ask={ask}
            cut={active ? cut : undefined}
            select={(index) => {
              select(index)
              seek({ key: jump.key + 1, at: plan.cenas[index].inicio })
            }}
            scene={scene}
          />
        )}
        {active && step === 4 && (
          <CutExport cut={cut} project={{ plan, files: project.files }} busy={busy} />
        )}
      </div>
      {!recording && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" onClick={back}>
            {t('Back')}
          </Button>
          <OpenCut load={load} />
          <span className="ms-auto text-xs text-secondary">
            {launch
              ? `${t('Audio')} · ${project.files.size}`
              : plan.estilo === 'encaixe'
                ? `${t('Files')} · ${project.files.size}`
                : `${project.files.size}/${materials(plan).length} · ${t('Files')}`}
          </span>
        </div>
      )}
    </>
  )
}
