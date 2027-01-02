import { ChevronDown, ChevronRight } from 'lucide-react'
import { useId, useState } from 'react'

import { Button } from '../../../components/ui/button'
import { Checkbox } from '../../../components/ui/checkbox'
import { fieldClass } from '../../../components/ui/input-group'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'

import { LessonTrial } from './LessonTrial'
import { confidenceLabel, scopeLabel } from './director-labels'
import {
  DIRECTOR_LESSON_CONFIDENCES,
  DIRECTOR_LESSON_SCOPES,
  DIRECTOR_LIMITS,
} from './director-types'

import type {
  DirectorLesson,
  DirectorLessonConfidence,
  DirectorLessonInput,
  DirectorLessonPatch,
  DirectorLessonScope,
} from './director-types'

type Option = { id: string; name: string }
type Props = {
  tasks: { sessionId: string; title: string }[]
  projects: Option[]
  busy: boolean
  onCancel: () => void
} & (
  | { initial?: undefined; onSave: (lesson: DirectorLessonInput) => void }
  | { initial: DirectorLesson; onSave: (lesson: DirectorLessonPatch) => void }
)

const lessonReady = (scope: DirectorLessonScope, words: string, meaning: string, target: string) =>
  words.trim().length > 0 && meaning.trim().length > 0 && (scope === 'general' || Boolean(target))

function buildEditPatch(
  initial: DirectorLesson,
  base: DirectorLessonInput,
  evidence: string,
  confidence: DirectorLessonConfidence | '',
  confounded: boolean,
): DirectorLessonPatch {
  const patch: DirectorLessonPatch = { ...base }

  if (evidence) patch.evidence = evidence
  else if (initial.evidence) patch.evidence = null

  if (confidence) patch.confidence = confidence
  else if (initial.confidence) patch.confidence = null

  if (confounded) patch.confounded = true
  else if (initial.confounded) patch.confounded = null

  return patch
}

function LessonGroundingFields({
  id,
  evidence,
  confidence,
  confounded,
  busy,
  onEvidenceChange,
  onConfidenceChange,
  onConfoundedChange,
}: {
  id: string
  evidence: string
  confidence: DirectorLessonConfidence | ''
  confounded: boolean
  busy: boolean
  onEvidenceChange: (value: string) => void
  onConfidenceChange: (value: DirectorLessonConfidence | '') => void
  onConfoundedChange: (value: boolean) => void
}) {
  const confidenceOptions = [
    { value: '', label: t('Confidence: none|director') },
    ...DIRECTOR_LESSON_CONFIDENCES.map((value) => ({ value, label: confidenceLabel(value) })),
  ]

  return (
    <div id={id} className="flex flex-col gap-1.5 rounded bg-surface-sunken/70 p-2">
      <textarea
        aria-label={t('Evidence|director')}
        placeholder={t('Concrete excerpt or reference showing why (optional)|director')}
        className={`${fieldClass} resize-y py-1.5 text-[12px]`}
        rows={2}
        value={evidence}
        maxLength={DIRECTOR_LIMITS.lessonEvidence}
        disabled={busy}
        onChange={(event) => onEvidenceChange(event.target.value)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <AppSelect
          size="sm"
          ariaLabel={t('Confidence|director')}
          value={confidence}
          disabled={busy}
          options={confidenceOptions}
          onValueChange={(value) => onConfidenceChange(value as DirectorLessonConfidence | '')}
        />
        <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-secondary">
          <Checkbox checked={confounded} disabled={busy} onCheckedChange={onConfoundedChange} />
          <span>{t('Multiple changes happened at once (uncertain attribution)|director')}</span>
        </label>
      </div>
    </div>
  )
}

function submitLesson(
  props: Props,
  state: {
    scope: DirectorLessonScope
    words: string
    meaning: string
    target: string
    evidence: string
    confidence: DirectorLessonConfidence | ''
    confounded: boolean
  },
) {
  const trimmedEvidence = state.evidence.trim()
  const base: DirectorLessonInput = {
    scope: state.scope,
    words: state.words.trim(),
    meaning: state.meaning.trim(),
    ...(state.scope === 'task' ? { sessionId: state.target } : {}),
    ...(state.scope === 'project' ? { projectId: state.target } : {}),
  }

  if (props.initial) {
    props.onSave(
      buildEditPatch(props.initial, base, trimmedEvidence, state.confidence, state.confounded),
    )

    return
  }
  props.onSave({
    ...base,
    ...(trimmedEvidence ? { evidence: trimmedEvidence } : {}),
    ...(state.confidence ? { confidence: state.confidence } : {}),
    ...(state.confounded ? { confounded: true } : {}),
  })
}

function initialLessonState(initial: DirectorLesson | undefined) {
  if (!initial) {
    return {
      scope: 'general' as DirectorLessonScope,
      words: '',
      meaning: '',
      target: '',
      evidence: '',
      confidence: '' as DirectorLessonConfidence | '',
      confounded: false,
      showDetails: false,
    }
  }

  return {
    scope: initial.scope,
    words: initial.words,
    meaning: initial.meaning,
    target: initial.sessionId ?? initial.projectId ?? '',
    evidence: initial.evidence ?? '',
    confidence: initial.confidence ?? ('' as const),
    confounded: Boolean(initial.confounded),
    showDetails: Boolean(initial.evidence ?? initial.confidence ?? initial.confounded),
  }
}

/** A lesson's words, their meaning, where they apply, and optional grounding metadata. */
export function LessonForm(props: Props) {
  const { initial, tasks, projects, busy, onCancel } = props
  const start = initialLessonState(initial)
  const [scope, setScope] = useState<DirectorLessonScope>(start.scope)
  const [words, setWords] = useState(start.words)
  const [meaning, setMeaning] = useState(start.meaning)
  const [target, setTarget] = useState(start.target)
  const [evidence, setEvidence] = useState(start.evidence)
  const [confidence, setConfidence] = useState<DirectorLessonConfidence | ''>(start.confidence)
  const [confounded, setConfounded] = useState(start.confounded)
  const [showDetails, setShowDetails] = useState(start.showDetails)
  const groundingId = useId()
  const targets =
    scope === 'task'
      ? tasks.map((task) => ({ value: task.sessionId, label: task.title || task.sessionId }))
      : projects.map((project) => ({ value: project.id, label: project.name }))
  const ready = lessonReady(scope, words, meaning, target)
  const hasGrounding = evidence.trim() !== '' || confidence !== '' || confounded

  return (
    <form
      className="flex flex-col gap-1.5 rounded-md border border-line-control/70 p-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (!ready) return
        submitLesson(props, { scope, words, meaning, target, evidence, confidence, confounded })
      }}
    >
      <input
        aria-label={t('Words')}
        placeholder={t('Words, e.g. “ship it”')}
        className={`${fieldClass} h-8`}
        value={words}
        maxLength={DIRECTOR_LIMITS.lessonText}
        disabled={busy}
        onChange={(event) => setWords(event.target.value)}
      />
      <textarea
        aria-label={t('What they mean')}
        placeholder={t('What they mean to you')}
        className={`${fieldClass} resize-y py-2 text-[12.5px]`}
        rows={2}
        value={meaning}
        maxLength={DIRECTOR_LIMITS.lessonText}
        disabled={busy}
        onChange={(event) => setMeaning(event.target.value)}
      />
      <div>
        <button
          type="button"
          aria-expanded={showDetails}
          aria-controls={groundingId}
          className="inline-flex cursor-pointer items-center gap-1 rounded py-0.5 text-[11.5px] font-medium text-secondary outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-line-focus"
          onClick={() => setShowDetails((open) => !open)}
        >
          {showDetails ? (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" aria-hidden />
          )}
          {showDetails
            ? t('Hide evidence & confidence|director')
            : t('Add evidence & confidence|director')}
          {!showDetails && hasGrounding && (
            <span
              className="ml-0.5 inline-block size-1.5 rounded-full bg-action-primary"
              aria-hidden
            />
          )}
        </button>
      </div>
      {ready && !busy && (
        <LessonTrial key={JSON.stringify([scope, target])} words={words} meaning={meaning} />
      )}
      {showDetails && (
        <LessonGroundingFields
          id={groundingId}
          {...{ evidence, confidence, confounded, busy }}
          onEvidenceChange={setEvidence}
          onConfidenceChange={setConfidence}
          onConfoundedChange={setConfounded}
        />
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <AppSelect
          size="sm"
          ariaLabel={t('Applies to')}
          value={scope}
          disabled={busy}
          options={DIRECTOR_LESSON_SCOPES.map((value) => ({ value, label: scopeLabel(value) }))}
          onValueChange={(value) => {
            setScope(value as DirectorLessonScope)
            setTarget('')
          }}
        />
        {scope !== 'general' && (
          <AppSelect
            size="sm"
            ariaLabel={scope === 'task' ? t('Task|director') : t('Project|director')}
            value={target}
            disabled={busy}
            options={targets}
            onValueChange={setTarget}
          />
        )}
        <span className="ml-auto flex gap-1.5">
          <Button size="xs" variant="ghost" onClick={onCancel}>
            {t('Cancel')}
          </Button>
          <Button size="xs" type="submit" disabled={busy || !ready}>
            {t('Save')}
          </Button>
        </span>
      </div>
    </form>
  )
}
