import { localSwitch } from '../../project-workspaces/local-switch.ts'

const deliverableReview = localSwitch('mexerica.projectDeliverableReview.enabled')

export const useDeliverableReviewEnabled = deliverableReview.use
export const setDeliverableReviewEnabled = deliverableReview.set
