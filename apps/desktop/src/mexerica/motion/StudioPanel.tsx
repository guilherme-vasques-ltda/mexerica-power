import { Clapperboard, X } from 'lucide-react'
import { useContext, useMemo, useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'

import { OpenCut } from './CutFiles'
import { CutStudio } from './CutStudio'
import { DraftActions } from './DraftActions'
import { Editions } from './Editions'
import { ExampleProject } from './exampleContext'
import MotionStudio from './MotionStudio'
import { latestProduction } from './production'
import { ReviewOffer } from './ReviewOffer'
import { useCutDraft } from './useCutDraft'

import type { WorkingCut } from './revision'
import type { Draft } from './useCutDraft'
import type { ComponentProps } from 'react'

export default function StudioPanel(props: ComponentProps<typeof MotionStudio>) {
  const { selected, clearSelection, active, bot, messages, close } = props
  const [project, change] = useState<WorkingCut>()
  const [working, edit] = useState<Draft>()
  const [receipt, summarize] = useState<string>()
  const [prior, remember] = useState<Draft>()
  const [undoing, swapped] = useState(false)
  const [comparing, setComparing] = useState(false)
  const [busy, recording] = useState(false)
  const [version, bump] = useState(0)
  const [opened, open] = useState(false)
  const [seen, mark] = useState<string>()
  const example = useContext(ExampleProject)
  const offer = useMemo(() => latestProduction(messages, bot, selected), [messages, bot, selected])
  const pending = offer && (selected || offer.id !== seen) ? offer : null
  const show = opened && project && (!selected || Boolean(offer))
  const review = !show && pending
  const displayed = show ? working?.project.plan : pending?.plan

  const restore = useStableCallback((draft: Draft) => {
    edit(draft)
    change(draft.project)
    mark(draft.seen)
    open(true)
  })
  const { status, store, again, offline } = useCutDraft(props.scope, restore)
  const sync = useStableCallback((snapshot: WorkingCut) => {
    const draft = { project: snapshot, base: working?.base, seen }

    edit(draft)
    store(draft)
  })
  const insertAndClose = useStableCallback((text: string, paths?: string[]) => {
    props.insert(text, paths)
    close()
  })

  function showCut(next: Draft) {
    remember(working)
    restore(next)
    bump((n) => n + 1)
    clearSelection()
  }
  function load(next: WorkingCut, names?: string) {
    summarize(names)
    swapped(false)
    showCut({ project: next, base: offer?.plan ?? next.plan, seen: offer?.id })
  }
  function dismiss() {
    mark(offer?.id)
    clearSelection()
    if (working) {
      open(true)
      store({ ...working, seen: offer?.id })
    }
  }
  function discard() {
    store(undefined, () => {
      edit(undefined)
      change(undefined)
      remember(undefined)
      open(false)
    })
  }
  if (status === 'loading' || status === 'failed')
    return active ? (
      <aside
        aria-label={t('Video studio')}
        className="flex items-center gap-2 bg-surface-panel p-4 text-[13px] text-main"
      >
        {status === 'loading' ? (
          t('Loading…')
        ) : (
          <>
            <span>{t("Drafts didn't load.")}</span>
            <Button size="sm" variant="secondary" onClick={again}>
              {t('Retry')}
            </Button>
            <Button size="sm" variant="ghost" onClick={offline}>
              {t('Keep editing')}
            </Button>
          </>
        )}
        <IconButton icon={<X />} label={t('Close')} onClick={close} />
      </aside>
    ) : null

  return (
    <>
      <MotionStudio
        {...props}
        active={active && !show && !review}
        projects={
          <>
            <div className="flex flex-wrap items-center gap-2">
              <OpenCut load={load} />
              {project && (
                <DraftActions
                  resume={() => {
                    clearSelection()
                    open(true)
                  }}
                  discard={discard}
                />
              )}
              {example && !pending && (
                <Button size="sm" variant="secondary" onClick={() => load(example)}>
                  {t('Example')} · {example.plan.estilo === 'lancamento' ? t('Launch') : 'PULSO'}
                </Button>
              )}
            </div>
            <Editions load={load} />
          </>
        }
      />
      {(project || review) && (
        <aside
          aria-label={t('Video studio')}
          data-motion-studio=""
          hidden={!active || (!show && !review)}
          className={`${
            active && (show || review) ? 'flex ' : 'hidden '
          }absolute inset-0 z-10 min-h-0 flex-col gap-3 bg-surface-panel p-4 text-[13px] text-main @[820px]/channel:static @[820px]/channel:w-[52%] @[820px]/channel:max-w-[680px] @[820px]/channel:shrink-0`}
        >
          <div className="flex items-center gap-2">
            <Clapperboard size={18} className="text-secondary" />
            <h2 className="min-w-0 truncate text-[15px] font-semibold">
              {t('Video studio')}
              {displayed?.estilo === 'samba' && ' · SAMBA'}
              {displayed?.estilo === 'pulso' && ' · PULSO'}
              {displayed?.estilo === 'lancamento' && ` · ${t('Launch')}`}
              {displayed?.estilo === 'encaixe' && displayed.marca && ` · ${displayed.marca.nome}`}
            </h2>
            <span dir="ltr" className="ms-auto shrink-0 text-xs text-tertiary">
              {!displayed || (displayed.estilo === 'lancamento' && show)
                ? ''
                : `${displayed.formato} · `}
              {displayed?.segundos} s
            </span>
            <IconButton icon={<X />} label={t('Close')} onClick={close} />
          </div>
          {pending && (
            <ReviewOffer
              key={pending.id}
              active={active}
              onCompare={setComparing}
              offer={pending}
              current={working?.project}
              base={working?.base}
              example={example}
              accept={load}
              dismiss={dismiss}
              busy={busy}
            />
          )}
          {show && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-secondary">
              {prior && (
                <Button
                  size="xs"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    showCut({ ...prior, seen })
                    swapped(!undoing)
                  }}
                >
                  {undoing ? t('Redo') : t('Undo')}
                </Button>
              )}
              {receipt && !undoing && (
                <span role="status" className="min-w-0 flex-1 truncate" title={receipt}>
                  {t('Changes')} · {receipt}
                </span>
              )}
              <span className="ms-auto">
                {status === 'offline' || status === 'lost' ? (
                  <span role="alert">{t('It could not be saved on this device.')} · ZIP</span>
                ) : (
                  <>
                    {status === 'saved' && t('Draft saved')}
                    {status === 'saving' && t('Saving…')}
                    {status === 'ready' && t('Draft')} · {t('This device')}
                  </>
                )}
              </span>
            </div>
          )}
          {review && (
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto scrollbar-thin">
              <div className="flex flex-wrap gap-2">
                <OpenCut load={load} />
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    mark(pending.id)
                    clearSelection()
                  }}
                >
                  {t('Back')}
                </Button>
              </div>
              <p className="break-words text-secondary">{pending.plan.direcao}</p>
              {pending.plan.cenas.map((s, i) => (
                <div key={s.id} className="break-words">
                  <p className="font-semibold">
                    {i + 1}. {s.objetivo} · {s.inicio}–{s.fim} s
                  </p>
                  <p className="text-secondary">{s.visual}</p>
                  {s.fala && <p>{s.fala}</p>}
                </div>
              ))}
              <Editions load={load} />
            </div>
          )}
          {project && (
            <div
              className={show ? '@container/studio flex min-h-0 flex-1 flex-col gap-3' : 'hidden'}
            >
              <CutStudio
                key={version}
                scope={props.scope}
                active={Boolean(active && show && !comparing)}
                project={project}
                sync={sync}
                onBusy={recording}
                change={change}
                load={load}
                insert={insertAndClose}
                back={() => {
                  if (pending) dismiss()
                  else clearSelection()
                  open(false)
                }}
              />
            </div>
          )}
        </aside>
      )}
    </>
  )
}
