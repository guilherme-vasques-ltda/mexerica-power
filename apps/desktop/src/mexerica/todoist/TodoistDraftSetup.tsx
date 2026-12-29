import { useRef, useState } from 'react'

import { TODOIST_EFFECTS } from '../../../shared/mexerica/todoist'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { effectLabel } from '../connection-policy-labels'

import { canReadProject, permitsProject, todoistEffects } from './access'
import { todoistHints } from './copy'
import { checkDraftDestination } from './draft-destination'
import { projectChoices } from './names'
import { TodoistProjectSelect } from './TodoistProjectSelect'
import { useSaveTodoistDraftAccess } from './use-todoist'

import type {
  TodoistAccount,
  TodoistEffect,
  TodoistProject,
} from '../../../shared/mexerica/todoist'
import type { TodoistDraftDestination } from './draft-destination'

type Props = {
  scope: TodoistDraftDestination
  account: TodoistAccount
  projects: TodoistProject[]
  busy: boolean
  onUse: (id: string) => Promise<void>
  draftCurrent: () => boolean
}

export function TodoistDraftSetup({ scope, account, projects, busy, onUse, draftCurrent }: Props) {
  const { teamId, channelId, botId } = scope
  const save = useSaveTodoistDraftAccess(teamId)
  const [projectId, setProject] = useState('')
  const [review, setReview] = useState<{ revision?: string; effects: TodoistEffect[] }>()
  const validating = useRef(false)
  const panel = useRef<HTMLDivElement>(null)
  const [checking, setChecking] = useState(false)
  const choices = projectChoices(projects)
  const project = choices.find((row) => row.value === projectId)
  const permitted = Boolean(project && permitsProject(account, project.value))
  const revision = account.accessRevision
  const configured = todoistEffects(account, botId)
  const effects = review?.revision === revision && review ? review.effects : configured
  const needsSave = Boolean(
    project &&
    (!canReadProject(account, botId, projectId) ||
      TODOIST_EFFECTS.some((effect) => configured.includes(effect) !== effects.includes(effect))),
  )
  const disabled = busy || checking || save.isPending
  const hints = todoistHints()
  const grantable = (effect: TodoistEffect) =>
    effect === 'read' || (effect === 'delete' ? account.canDelete : !account.readOnly)

  async function commit() {
    if (!revision || !project || !effects.includes('read') || validating.current || disabled) return
    validating.current = true
    setChecking(true)
    const node = panel.current

    try {
      const allowed = await checkDraftDestination(scope)

      if (!node?.isConnected) return
      if (!allowed || !draftCurrent()) {
        toast.error(t('Your draft or access changed. Choose Todoist again.'))

        return
      }
      save.mutate(
        { channelId, botId, projectId, revision, effects },
        {
          onSuccess: () => setReview(undefined),
        },
      )
    } catch (error) {
      if (node?.isConnected)
        toast.apiError(t('Could not check Todoist access'), error, {
          fallback: t('Check your connection and try again.'),
        })
    } finally {
      validating.current = false
      if (node?.isConnected) setChecking(false)
    }
  }

  return (
    <div ref={panel} className="space-y-3">
      <TodoistProjectSelect
        value={project ? projectId : ''}
        disabled={checking || save.isPending || busy}
        onValueChange={setProject}
        options={choices}
      />
      {project && (
        <>
          <fieldset className="space-y-1.5" disabled={disabled}>
            <legend className="pb-1 font-medium">{t('What this Agent may do')}</legend>
            {TODOIST_EFFECTS.filter(grantable).map((effect) => (
              <label key={effect} className="flex items-start gap-2">
                <Checkbox
                  checked={effects.includes(effect)}
                  onCheckedChange={(checked) =>
                    setReview({
                      revision,
                      effects: checked
                        ? [...effects, effect]
                        : effects.filter((other) => effect !== other),
                    })
                  }
                />
                <span>
                  {effectLabel(effect)}
                  <span className="block text-[12px] text-secondary">{hints[effect]}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {needsSave && (
            <p className="text-[12.5px] text-secondary">
              {t('This Agent can use these actions across the projects allowed on this account.')}
              {!permitted && (
                <>
                  {' '}
                  {t(
                    'Adding this project also gives access to other Agents already allowed on this account.',
                  )}
                </>
              )}
            </p>
          )}
          {needsSave ? (
            <Button
              disabled={!revision || !effects.includes('read') || disabled}
              onClick={() => void commit()}
            >
              {t('Save access')}
            </Button>
          ) : (
            <Button disabled={disabled} onClick={() => void onUse(projectId)}>
              {t('Use in this request')}
            </Button>
          )}
        </>
      )}
    </div>
  )
}
