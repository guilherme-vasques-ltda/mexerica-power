// A new issue, quickly: a title and, if wanted, the rest.
import { Box, RefreshCw, Tag } from 'lucide-react'
import { useRef, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { Kbd } from '../../components/ui/kbd'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { useCreateIssue } from './actions'
import { propertyChoices, propertyName } from './choices'
import { cycleName, priorityName } from './copy'
import { LabelPill, PersonMark, PriorityMark, StateMark } from './marks'
import { boardStates, stateFill } from './model'
import { Picker } from './Picker'

import type { IssueDraft, Named, TeamMeta } from '../../../shared/mexerica/project-issues/model'
import type { Values } from './choices'
import type { Property } from './context'
import type { Where } from './queries'

/** Where the person asked from: a group or column starts the draft there. */
export type CreateStart = { teamId?: string; stateId?: string }

const EMPTY: Values = {
  priority: 0,
  assigneeId: null,
  labelIds: [],
  cycleId: null,
  projectId: null,
}

const firstState = (team: TeamMeta) =>
  boardStates(team.states).find((state) => state.type === 'unstarted') ??
  boardStates(team.states)[0]

export function CreateDialog({
  at,
  teams,
  projects,
  fixedProject,
  start,
  onClose,
}: {
  at: Where
  teams: TeamMeta[]
  projects: Named[]
  /** The link is to one Linear project: every new issue goes into it. */
  fixedProject: boolean
  start: CreateStart
  onClose: () => void
}) {
  const [teamId, setTeamId] = useState(start.teamId ?? teams[0]!.id)
  const team = teams.find((each) => each.id === teamId) ?? teams[0]!
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [values, setValues] = useState<Values>({ ...EMPTY, stateId: start.stateId })
  const [another, setAnother] = useState(false)
  const [picker, setPicker] = useState<{ property: Property | 'team'; anchor: Element }>()
  /** One id per issue: trying again after a failure asks for the same one. */
  const id = useRef(crypto.randomUUID())
  const titleRef = useRef<HTMLInputElement>(null)
  const create = useCreateIssue(at)
  const state = team.states.find((each) => each.id === values.stateId) ?? firstState(team)
  const assignee = team.members.find((person) => person.id === values.assigneeId)
  const labels = team.labels.filter((label) => values.labelIds.includes(label.id))
  const cycle = team.cycles.find((each) => each.id === values.cycleId)
  const project = projects.find((each) => each.id === values.projectId)
  const ready = Boolean(title.trim()) && !create.isPending

  const submit = () => {
    if (!ready) return
    const draft: IssueDraft = {
      id: id.current,
      teamId: team.id,
      title: title.trim(),
      ...(description.trim() && { description: description.trim() }),
      ...(state && { stateId: state.id }),
      ...(values.assigneeId && { assigneeId: values.assigneeId }),
      priority: values.priority,
      ...(values.labelIds.length && { labelIds: values.labelIds }),
      ...(values.cycleId && { cycleId: values.cycleId }),
      ...(values.projectId && { projectId: values.projectId }),
    }

    create.mutate(draft, {
      onSuccess: () => {
        if (!another) return onClose()
        id.current = crypto.randomUUID()
        setTitle('')
        setDescription('')
        titleRef.current?.focus()
      },
    })
  }

  const pick = (value: string) => {
    const property = picker!.property

    if (property === 'team') {
      setTeamId(value)
      setValues(EMPTY)
    } else if (property === 'labels') {
      // Stays open: several may be chosen.
      setValues((now) => ({
        ...now,
        labelIds: now.labelIds.includes(value)
          ? now.labelIds.filter((each) => each !== value)
          : [...now.labelIds, value],
      }))

      return
    } else
      setValues((now) => ({
        ...now,
        ...(property === 'state' && { stateId: value }),
        ...(property === 'priority' && { priority: Number(value) }),
        ...(property === 'assignee' && { assigneeId: value === 'none' ? null : value }),
        ...(property === 'cycle' && { cycleId: value === 'none' ? null : value }),
        ...(property === 'project' && { projectId: value === 'none' ? null : value }),
      }))
    setPicker(undefined)
  }

  const pill = (property: Property | 'team', children: React.ReactNode, label: string) => (
    <Button
      variant="secondary"
      size="sm"
      aria-label={label}
      aria-haspopup="listbox"
      onClick={(event) => setPicker({ property, anchor: event.currentTarget })}
      className="gap-1.5 font-normal"
    >
      {children}
    </Button>
  )

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Create issue in {team}', { team: team.name })}
      width={540}
      footer={
        <div className="flex items-center justify-end gap-2 px-5 py-3">
          <Button variant="ghost" size="sm" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button size="sm" disabled={!ready} onClick={submit}>
            {create.isPending ? t('Creating…') : t('Create issue')}
            <Kbd combo="mod+enter" className="border-current text-current" />
          </Button>
        </div>
      }
    >
      <div className="px-5 pb-4">
        {' '}
        <div
          className="grid gap-2"
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit()
          }}
        >
          <input
            ref={titleRef}
            autoFocus
            value={title}
            maxLength={500}
            aria-label={t('Title')}
            placeholder={t('Issue title')}
            onChange={(event) => setTitle(event.target.value)}
            className="w-full border-b border-transparent bg-transparent py-1 text-[18px] font-semibold text-main outline-none placeholder:text-tertiary focus:border-line-focus"
          />
          <textarea
            value={description}
            maxLength={50_000}
            aria-label={t('Description')}
            placeholder={t('Description (optional)')}
            onChange={(event) => setDescription(event.target.value)}
            className="min-h-[70px] w-full resize-none border-b border-transparent bg-transparent text-[13px] text-main outline-none placeholder:text-tertiary focus:border-line-focus"
          />
          <div className="flex flex-wrap gap-1.5">
            {teams.length > 1 && pill('team', team.name, t('Team'))}
            {state &&
              pill(
                'state',
                <>
                  <StateMark type={state.type} color={state.color} fill={stateFill(state, team)} />
                  {state.name}
                </>,
                propertyName('state'),
              )}
            {pill(
              'priority',
              <>
                <PriorityMark priority={values.priority} />
                {priorityName(values.priority)}
              </>,
              propertyName('priority'),
            )}
            {pill(
              'assignee',
              <>
                <PersonMark person={assignee ?? null} size={18} />
                {assignee?.name ?? propertyName('assignee')}
              </>,
              propertyName('assignee'),
            )}
            {pill(
              'labels',
              labels.length ? (
                labels.map((label) => <LabelPill key={label.id} label={label} />)
              ) : (
                <>
                  <Tag className="h-4 w-4" aria-hidden />
                  {propertyName('labels')}
                </>
              ),
              propertyName('labels'),
            )}
            {pill(
              'cycle',
              <>
                <RefreshCw className="h-4 w-4" aria-hidden />
                {cycle ? cycleName(cycle) : propertyName('cycle')}
              </>,
              propertyName('cycle'),
            )}
            {!fixedProject &&
              pill(
                'project',
                <>
                  <Box className="h-4 w-4" aria-hidden />
                  {project?.name ?? propertyName('project')}
                </>,
                propertyName('project'),
              )}
          </div>
          <label className="flex items-center justify-between gap-3 pt-1 text-[13px] text-main">
            {t('Create another next')}
            <Switch checked={another} onChange={setAnother} label={t('Create another next')} />
          </label>
        </div>
        {picker && (
          <Picker
            anchor={picker.anchor}
            label={picker.property === 'team' ? t('Team') : propertyName(picker.property)}
            choices={
              picker.property === 'team'
                ? teams.map((each) => ({
                    value: each.id,
                    label: each.name,
                    selected: each.id === team.id,
                  }))
                : propertyChoices(
                    picker.property,
                    { ...values, stateId: state?.id },
                    team,
                    projects,
                  )
            }
            onPick={pick}
            onClose={() => setPicker(undefined)}
          />
        )}
      </div>
    </Modal>
  )
}
