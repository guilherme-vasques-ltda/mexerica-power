import {
  Ban,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleHelp,
  Clock,
  Eye,
  LoaderCircle,
  OctagonPause,
} from 'lucide-react'

import { t } from '../../i18n'

import type { WorkStatus } from './workStatus'

export const STATUSES = {
  waiting: { Icon: CircleHelp, tone: 'text-warning', label: () => t('Waiting for you') },
  running: { Icon: LoaderCircle, tone: 'text-success', label: () => t('Running') },
  queued: { Icon: Clock, tone: 'text-tertiary', label: () => t('Queued') },
  failed: { Icon: CircleAlert, tone: 'text-error', label: () => t('Failed') },
  paused: { Icon: Clock, tone: 'text-tertiary', label: () => t('Waiting') },
  blocked: { Icon: OctagonPause, tone: 'text-warning', label: () => t('Blocked|work') },
  review: { Icon: Eye, tone: 'text-secondary', label: () => t('Ready for review|work') },
  done: { Icon: CircleCheck, tone: 'text-tertiary', label: () => t('Done') },
  unconfirmed: { Icon: CircleDashed, tone: 'text-tertiary', label: () => t('Unconfirmed|work') },
  stopped: { Icon: Ban, tone: 'text-tertiary', label: () => t('Stopped') },
}

export const workStatusLabel = (status: WorkStatus) => STATUSES[status].label()
