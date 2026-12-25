// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { CircleAlert } from 'lucide-react'

/** On the corner of the E-mail button while the server could not be asked. Its label says it in words. */
export const MailFailedMark = () => (
  <CircleAlert
    aria-hidden
    data-mail-failed=""
    className="absolute end-0.5 top-0.5 !size-3 text-status-warning"
  />
)
