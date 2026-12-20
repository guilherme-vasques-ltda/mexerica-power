import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'

import { scopeLabel } from './director-labels'
import { DIRECTOR_LESSON_SCOPES, DIRECTOR_LIMITS } from './director-types'

import type { DirectorLesson, DirectorLessonInput, DirectorLessonScope } from './director-types'

type Option = { id: string; name: string }

const lessonReady = (scope: DirectorLessonScope, words: string, meaning: string, target: string) =>
  words.trim().length > 0 && meaning.trim().length > 0 && (scope === 'general' || Boolean(target))

/** A lesson's words, their meaning, and where they apply. */
export function LessonForm({
  initial,
  tasks,
  projects,
  busy,
  onSave,
  onCancel,
}: {
  initial?: DirectorLesson
  tasks: { sessionId: string; title: string }[]
  projects: Option[]
  busy: boolean
  onSave: (lesson: DirectorLessonInput) => void
  onCancel: () => void
}) {
  const [scope, setScope] = useState<DirectorLessonScope>(initial?.scope ?? 'general')
  const [words, setWords] = useState(initial?.words ?? '')
  const [meaning, setMeaning] = useState(initial?.meaning ?? '')
  const [target, setTarget] = useState(initial?.sessionId ?? initial?.projectId ?? '')
  const targets =
    scope === 'task'
      ? tasks.map((task) => ({ value: task.sessionId, label: task.title || task.sessionId }))
      : projects.map((project) => ({ value: project.id, label: project.name }))
  const ready = lessonReady(scope, words, meaning, target)

  return (
    <form
      className="flex flex-col gap-1.5 rounded-md border border-line-control/70 p-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (!ready) return
        onSave({
          scope,
          words: words.trim(),
          meaning: meaning.trim(),
          ...(scope === 'task' ? { sessionId: target } : {}),
          ...(scope === 'project' ? { projectId: target } : {}),
        })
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
