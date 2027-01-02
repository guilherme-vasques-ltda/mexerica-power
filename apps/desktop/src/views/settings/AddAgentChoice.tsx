// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Box, Laptop } from 'lucide-react'

import { t } from '../../i18n'
import { hasComputer } from '../../mexerica/computer/here'
import { ADD_COMPUTER_ENABLED } from '../../mexerica/availability'
import { CloudBaseChoice } from '../../mexerica/computers/CloudBaseChoice'
import { useCloudBaseChoice } from '../../mexerica/computers/useCloudBaseChoice'

import { RENTED_COMPUTER_DESCRIPTION } from './boxCreatePresentation'
import { StepActions } from './StepActions'

import type { ReactNode } from 'react'

/** One option card in Add agent: an icon, a title and what it does. */
export function Choice({
  icon,
  title,
  description,
  disabled,
  onClick,
}: {
  icon: ReactNode
  title: string
  description: string
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex w-full items-start gap-3 rounded-lg border border-line-control px-3.5 py-3 text-left transition-colors hover:border-line-control hover:bg-state-hover disabled:cursor-not-allowed disabled:opacity-60"
    >
      <span className="mt-0.5 text-secondary">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-main">{title}</span>
        <span className="mt-0.5 block text-[12px] text-tertiary">{description}</span>
      </span>
    </button>
  )
}

/** Add computer's first step: a computer rented from Nuphos or your own. */
export function AddAgentChoices({
  teamId,
  boxAvailable,
  teamAccountOnly = false,
  footer,
  onCloud,
  onJoin,
  onCancel,
}: {
  teamId: string
  boxAvailable: boolean
  /** Boxes go only on the team's own instabox account, billed by instabox. */
  teamAccountOnly?: boolean
  footer: HTMLElement | null
  onCloud: () => void
  /** Connect your own machine: shows a one-time join command. */
  onJoin: () => void
  onCancel: () => void
}) {
  const base = useCloudBaseChoice(teamId, onCancel)

  return (
    <div className="space-y-2">
      {boxAvailable && (
        <Choice
          icon={<Box className="h-4 w-4" />}
          title={
            teamAccountOnly
              ? t('Computer on your instabox account')
              : t('Rent a computer from Nuphos')
          }
          description={
            teamAccountOnly
              ? t("A computer on your team's instabox account, billed by instabox.")
              : RENTED_COMPUTER_DESCRIPTION
          }
          onClick={onCloud}
        />
      )}
      {/* The join command is a credential of its own, which the web client does not make. */}
      {hasComputer() && (
        <Choice
          icon={<Laptop className="h-4 w-4" />}
          title={t('Your own computer')}
          description={
            ADD_COMPUTER_ENABLED
              ? t('A laptop or server you run, connected over SSH or with a one-time command.')
              : t('Coming soon')
          }
          disabled={!ADD_COMPUTER_ENABLED}
          onClick={onJoin}
        />
      )}
      <CloudBaseChoice {...base} />
      <StepActions footer={footer} className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-md px-3 py-1.5 text-[12.5px] text-secondary hover:bg-state-hover"
        >
          {t('Cancel')}
        </button>
        {base.action}
      </StepActions>
    </div>
  )
}
