// What Analyze all found, by what the person has to do about it.
import clsx from 'clsx'
import { ChevronDown, Ellipsis, Server } from 'lucide-react'
import { useId, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { KINDS, MARKS } from './marks'
import { problemText, repairOf, repairText, rowsOf } from './problems'
import { DescribeDialog, PassageDialog, TwinDialog } from './RepairDialogs'

import type { AnalyzedSkill } from '../../../shared/mexerica/skill-checkup.ts'
import type { SkillScope, TeamSkillSummary } from '../../api'
import type { MenuState } from '../../views/skills/skillsShared'
import type { Repair, Row } from './problems'
import type { ReactNode } from 'react'

/** What the Skills page gives to the analysis. */
export type CheckupPage = {
  /** The skills the page shows, already filtered by its search. */
  rows: readonly TeamSkillSummary[]
  /** Every skill, for the other one of a pair when the search hides it. */
  all: readonly TeamSkillSummary[]
  origin?: (skill: TeamSkillSummary) => ReactNode
  canEdit: boolean
  canDelete: boolean
  /** Opens a skill, ready to receive the file that is missing. */
  open: (name: string, missing?: string) => void
  /** Reloads the page after a repair, on that skill when it still exists. */
  changed: (name: string | null) => void
  menu: (menu: MenuState) => void
}

const COLUMNS =
  'grid grid-cols-[minmax(120px,232px)_minmax(0,1fr)_auto] items-center gap-x-4 px-6 @3xl:grid-cols-[minmax(120px,232px)_minmax(0,1fr)_150px_190px]'

function Group({
  kind,
  count,
  note,
  children,
}: {
  kind: (typeof KINDS)[number]
  count: number
  note?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(kind !== 'ok')
  const list = useId()
  const { Icon, ink, label } = MARKS[kind]

  return (
    <section className="mb-2">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={list}
          className="flex h-10 w-full items-center gap-2 px-6 text-[13px] outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus"
          onClick={() => setOpen(!open)}
        >
          <ChevronDown
            className={clsx(
              'h-3.5 w-3.5 text-tertiary transition-transform motion-reduce:transition-none',
              !open && '-rotate-90 rtl:rotate-90',
            )}
            strokeWidth={2}
          />
          <Icon className={clsx('h-4 w-4', ink)} strokeWidth={2} />
          <span className="font-semibold text-main">{label()}</span>
          <span className="tabular-nums text-tertiary">{count}</span>
          {note && <span className="ms-2 text-tertiary">{note}</span>}
        </button>
      </h3>
      {open && <ul id={list}>{children}</ul>}
    </section>
  )
}

export function CheckupResults({
  teamId,
  scope,
  skills,
  page,
}: {
  teamId: string
  scope: SkillScope
  skills: readonly AnalyzedSkill[]
  page: CheckupPage
}) {
  const [repairing, setRepairing] = useState<{ repair: Repair; row: Row } | null>(null)
  const byName = new Map(page.rows.map((skill) => [skill.name, skill]))
  const shown = skills.filter(({ name }) => byName.has(name))
  const start = (repair: Repair, row: Row) => {
    if (repair === 'open') page.open(row.name)
    else if (repair === 'upload') page.open(row.name, row.problem.path)
    else setRepairing({ repair, row })
  }
  const line = (name: string, key: string, row?: Row) => {
    const skill = byName.get(name)!
    const repair = row && repairOf(row.problem, page)

    return (
      <li key={key} className={clsx(COLUMNS, 'min-h-[52px] border-b border-line-control py-2')}>
        <button
          type="button"
          className="min-w-0 rounded text-start outline-none hover:underline focus-visible:ring-2 focus-visible:ring-line-focus"
          onClick={() => page.open(name)}
        >
          <span className="block truncate text-[13px] text-main">{skill.displayName}</span>
          <span className="mt-0.5 block truncate font-mono text-[11px] text-tertiary">{name}</span>
        </button>
        <span className="min-w-0 break-words text-[13px] leading-5 text-main">
          {row && problemText(row.problem)}
        </span>
        <span className="hidden min-w-0 @3xl:block">{page.origin?.(skill)}</span>
        <span className="flex items-center justify-between gap-2">
          {row && repair && (
            <Button type="button" size="sm" variant="secondary" onClick={() => start(repair, row)}>
              {repairText(repair)}
            </Button>
          )}
          {page.canDelete && (
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              className="ms-auto"
              aria-label={t('More actions')}
              onClick={(event) => {
                const { left, bottom } = event.currentTarget.getBoundingClientRect()

                page.menu({ skill, x: left, y: bottom })
              }}
            >
              <Ellipsis className="h-3.5 w-3.5" strokeWidth={1.8} />
            </Button>
          )}
        </span>
      </li>
    )
  }
  const dialog = repairing && {
    teamId,
    scope,
    row: repairing.row,
    onClose: () => setRepairing(null),
    onDone: (name: string | null) => {
      setRepairing(null)
      page.changed(name)
    },
  }

  return (
    <div className="@container flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div
          className={clsx(
            COLUMNS,
            'h-8 border-b border-line-control text-[13px] font-medium text-secondary',
          )}
        >
          <span>{t('Skill')}</span>
          <span>{t('What we found')}</span>
          <span className="hidden @3xl:block">{page.origin && t('Source')}</span>
          <span>{t('What to do')}</span>
        </div>
        {KINDS.map((kind) => {
          const group = shown.filter(MARKS[kind].has)

          if (group.length === 0) return null

          return (
            <Group
              key={kind}
              kind={kind}
              count={group.length}
              note={kind === 'ok' ? t('Nothing to do.') : undefined}
            >
              {kind === 'ok'
                ? group.map(({ name }) => line(name, name))
                : rowsOf(group, kind).map((row, index) =>
                    line(row.name, `${row.name} ${String(index)}`, row),
                  )}
            </Group>
          )
        })}
        {shown.length === 0 && (
          <p className="px-6 py-4 text-[13px] text-secondary">
            {t('No skills match your search.')}
          </p>
        )}
      </div>
      <p className="flex shrink-0 items-center gap-2 px-6 py-3 text-[12px] text-tertiary">
        <Server className="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
        {t('The analysis happens on your server and sends nothing outside.')}
      </p>
      {dialog && (repairing.repair === 'remove' || repairing.repair === 'where') && (
        <PassageDialog {...dialog} removable={repairing.repair === 'remove'} />
      )}
      {dialog && repairing.repair === 'describe' && <DescribeDialog {...dialog} />}
      {dialog && repairing.repair === 'choose' && <TwinDialog {...dialog} skills={page.all} />}
    </div>
  )
}
