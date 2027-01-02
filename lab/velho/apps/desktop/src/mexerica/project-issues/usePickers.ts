// The one open list: an issue's value, a filter, how to show the list or a Task's issue.
import { useState } from 'react'

import { t } from '../../i18n'

import {
  chipFieldName,
  filterChoices,
  FILTERS,
  projectsOn,
  propertyChoices,
  propertyName,
  valuesOf,
} from './choices'

import type { useIssueChange, useUpdateIssue } from './actions'
import type { Property } from './context'
import type { Chip, ChipField, Choices } from './model'
import type { PickerProps } from './Picker'
import type { Where } from './queries'
import type { useIssueData } from './useIssueData'
import type { Issue, IssueTask } from '../../../shared/mexerica/project-issues/model'
import type { Dispatch, SetStateAction } from 'react'

export type Open = Omit<PickerProps, 'onClose'>

export function usePickers({
  at,
  data,
  choices,
  setChoices,
  update,
  change,
}: {
  at: Where
  data: ReturnType<typeof useIssueData>
  choices: Choices
  setChoices: Dispatch<SetStateAction<Choices>>
  update: ReturnType<typeof useUpdateIssue>['update']
  change: ReturnType<typeof useIssueChange>
}) {
  const [open, setOpen] = useState<Open>()
  const close = () => setOpen(undefined)
  const meta = data.meta.data
  const projects = projectsOn(data.issues)
  const has = (chip: Chip) =>
    choices.chips.some((each) => each.field === chip.field && each.name === chip.name)

  const property = (which: Property, issue: Issue, anchor: Element) => {
    const team = meta?.teams.find((each) => each.id === issue.team.id)

    if (!team) return
    const pick = (value: string) => {
      const none = value === 'none' ? null : value

      close()
      if (which === 'state') {
        const state = team.states.find((each) => each.id === value)!

        if (state.id !== issue.state.id)
          update({ issue, changes: { stateId: value }, shown: { state } })
      } else if (which === 'priority')
        update({ issue, changes: { priority: Number(value) }, shown: { priority: Number(value) } })
      else if (which === 'assignee')
        update({
          issue,
          changes: { assigneeId: none },
          shown: { assignee: team.members.find((each) => each.id === value) ?? null },
        })
      else if (which === 'labels') {
        const had = issue.labels.some((label) => label.id === value)
        const labels = had
          ? issue.labels.filter((label) => label.id !== value)
          : [...issue.labels, team.labels.find((label) => label.id === value)!]

        update({ issue, changes: { labelIds: labels.map((each) => each.id) }, shown: { labels } })
      } else if (which === 'cycle')
        update({
          issue,
          changes: { cycleId: none },
          shown: { cycle: team.cycles.find((each) => each.id === value) ?? null },
        })
      else
        update({
          issue,
          changes: { projectId: none },
          shown: { project: projects.find((each) => each.id === value) ?? null },
        })
    }

    setOpen({
      anchor,
      label: propertyName(which),
      choices: propertyChoices(which, valuesOf(issue), team, projects),
      onPick: pick,
    })
  }

  const filterValues = (field: ChipField, anchor: Element) => {
    const chips = filterChoices(field, meta!, projects)

    setOpen({
      anchor,
      label: chipFieldName(field),
      choices: chips.map((chip) => ({ value: chip.name, label: chip.name, selected: has(chip) })),
      onPick: (name) => {
        const chip = chips.find((each) => each.name === name)!

        setChoices((now) => ({
          ...now,
          chips: has(chip)
            ? now.chips.filter((each) => each.field !== field || each.name !== name)
            : [...now.chips, chip],
        }))
        close()
      },
    })
  }

  const filter = (anchor: Element) => {
    if (!meta) return
    setOpen({
      anchor,
      label: t('Filter'),
      choices: FILTERS.map((field) => ({ value: field, label: chipFieldName(field), more: true })),
      onPick: (field) => filterValues(field as ChipField, anchor),
    })
  }

  /** Which issue a Task without one should follow, among those loaded. */
  const task = (waiting: IssueTask, anchor: Element) =>
    setOpen({
      anchor,
      label: t('Choose issue'),
      choices: data.issues.map((issue) => ({
        value: issue.id,
        label: `${issue.identifier} · ${issue.title}`,
      })),
      onPick: (issueId) => {
        close()
        change.mutate({
          op: {
            kind: 'projectIssueChoose',
            projectId: at.projectId,
            sessionId: waiting.sessionId,
            issueId,
          },
          failed: t('Could not choose the issue'),
        })
      },
    })

  return { open, close, show: setOpen, property, filter, task, projects }
}
