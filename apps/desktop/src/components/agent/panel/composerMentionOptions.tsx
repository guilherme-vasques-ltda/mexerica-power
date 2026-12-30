// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { Cpu, Laptop, LifeBuoy } from 'lucide-react'
import { useId } from 'react'

import { t } from '../../../i18n'
import { KIND_ICONS, kindLabel } from '../../../mexerica/projects-area/deliverables/labels'
import { TodoistMark } from '../../../mexerica/todoist/TodoistLogo'
import { draftActionLabel } from '../../../mexerica/todoist/use-draft-offer'
import { Avatar } from '../../Avatar'
import { AgentAvatar } from '../AgentAvatar'

import { deviceDetail } from './composerMention'
import { optionKey } from './composerMentionChips'
import { ComposerPicker, ComposerPickerRow } from './composerPicker'

import type { MentionOption } from './composerMentionChips'
import type { Popover } from '@base-ui/react/popover'
import type { ReactNode } from 'react'

function Row({ icon, label, detail }: { icon: ReactNode; label: string; detail?: string }) {
  return (
    <>
      {icon}
      <span className="truncate text-main">{label}</span>
      {detail && <span className="ms-auto truncate text-[11.5px] text-tertiary">{detail}</span>}
    </>
  )
}

const SECTION_TITLES: Record<MentionOption['kind'], string> = {
  member: t('People'),
  device: t('Computers'),
  session: t('Bots and tasks'),
  todoist: t('Connectors'),
  dev: t('Mexerica team|support report'),
  model: t('Models'),
  reviewer: t('Use only this model for one review step'),
  deliverable: t('Deliverables'),
}

function MentionOptionRow({
  option,
  devices,
}: {
  option: MentionOption
  devices: Extract<MentionOption, { kind: 'device' }>['device'][]
}) {
  switch (option.kind) {
    case 'todoist':
      return (
        <Row
          icon={<TodoistMark size={16} />}
          label="Todoist"
          detail={draftActionLabel(option.action)}
        />
      )
    case 'member':
      return (
        <Row
          icon={
            <Avatar
              src={option.member.avatarURL}
              name={option.member.name}
              size={18}
              className="rounded-full"
            />
          }
          label={option.member.name || option.member.email}
          detail={option.member.email}
        />
      )
    case 'device':
      return (
        <Row
          icon={<Laptop size={16} className="shrink-0 text-tertiary" />}
          label={option.device.label}
          detail={deviceDetail(option.device, devices)}
        />
      )
    case 'session':
      return (
        <Row
          icon={
            <AgentAvatar
              agentId={option.session.sessionId}
              avatar={option.session.avatar}
              provider={option.session.agentRuntime}
              size={18}
            />
          }
          detail={option.detail}
          label={option.session.title || option.session.firstMessage || t('Untitled task')}
        />
      )
    case 'dev':
      return (
        <Row
          icon={<LifeBuoy size={16} className="shrink-0 text-tertiary" />}
          label="@dev"
          detail={t('Report a problem|support report')}
        />
      )
    case 'model':
    case 'reviewer':
      return (
        <Row
          icon={<Cpu size={16} className="shrink-0 text-tertiary" />}
          label={option.model.label}
          detail={option.model.reviewerComputer ?? option.model.provider}
        />
      )
    case 'deliverable': {
      const Icon = KIND_ICONS[option.deliverable.kind]

      return (
        <Row
          icon={<Icon size={16} className="shrink-0 text-tertiary" />}
          label={option.deliverable.title}
          detail={kindLabel(option.deliverable.kind)}
        />
      )
    }
  }
}

/** Uses the same Base UI anchor positioning as the composer's menus. */
export function MentionPicker({
  options,
  active,
  anchor,
  onSelect,
  onActive,
  onClose,
  allDevices,
}: {
  options: MentionOption[]
  /** Every device, not just the matches shown, so a repeated name is caught. */
  allDevices: Extract<MentionOption, { kind: 'device' }>['device'][]
  active: number
  anchor: Popover.Positioner.Props['anchor']
  onSelect: (option: MentionOption) => void
  onActive: (index: number) => void
  onClose: () => void
}) {
  const headingId = useId()
  // Each kind is contiguous; `index` stays the option's place in the whole list.
  const sections = (
    ['member', 'device', 'session', 'todoist', 'deliverable', 'model', 'reviewer', 'dev'] as const
  )
    .map((kind) => ({
      kind,
      rows: options.flatMap((option, index) => (option.kind === kind ? [{ option, index }] : [])),
    }))
    .filter((section) => section.rows.length > 0)

  return (
    <ComposerPicker
      open={options.length > 0}
      anchor={anchor}
      className="w-[280px]"
      onClose={onClose}
    >
      {sections.map(({ kind, rows }, sectionIndex) => (
        <div key={kind} role="group" aria-labelledby={`${headingId}-${kind}`}>
          <div
            id={`${headingId}-${kind}`}
            className={clsx(
              'px-2 pb-1 text-[11px] font-medium text-tertiary',
              sectionIndex === 0 ? 'pt-1' : 'pt-2',
            )}
          >
            {SECTION_TITLES[kind]}
          </div>
          {rows.map(({ option, index }) => (
            <ComposerPickerRow
              key={optionKey(option)}
              selected={index === active}
              onSelect={() => onSelect(option)}
              onActive={() => onActive(index)}
            >
              <MentionOptionRow option={option} devices={allDevices} />
            </ComposerPickerRow>
          ))}
        </div>
      ))}
    </ComposerPicker>
  )
}
