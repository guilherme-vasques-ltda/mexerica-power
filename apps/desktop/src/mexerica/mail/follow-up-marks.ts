import { CircleAlert, CirclePause, Clock3, ScanEye, TriangleAlert } from 'lucide-react'

export const stateMarks = {
  pending: { Icon: CircleAlert, tone: 'text-link' },
  review: { Icon: ScanEye, tone: 'text-link' },
  unavailable: { Icon: TriangleAlert, tone: 'text-status-danger' },
  scheduled: { Icon: Clock3, tone: 'text-secondary' },
  paused: { Icon: CirclePause, tone: 'text-secondary' },
}
