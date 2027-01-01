import { api } from '../../api'

import type { CloudCustomerTransport } from './cloud-customer'

export const desktopCloudCustomerTransport: CloudCustomerTransport = {
  read: (teamId, selection) => api.atlasReadMexericaCloud(teamId, selection),
  reserve: (teamId, request) => api.atlasReserveMexericaCloud(teamId, request),
  resume: (teamId, request) => api.atlasResumeMexericaCloud(teamId, request),
  notifyMe: (teamId) => api.atlasNotifyMeMexericaCloud(teamId),
  removeNotification: (teamId) => api.atlasRemoveMexericaCloudNotification(teamId),
}
