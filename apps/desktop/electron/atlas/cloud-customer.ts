import { call } from './client.ts'

import type {
  CloudCustomerAnswer,
  CloudCustomerNotifyResult,
  CloudCustomerReserveRequest,
  CloudCustomerReserveResult,
  CloudCustomerResumeRequest,
  CloudCustomerResumeResult,
  CloudCustomerSelection,
} from '../../shared/mexerica/cloud-customer.ts'

type AtlasCall = (
  method: string,
  route: string,
  body?: unknown,
  options?: { onHttpError?: (status: number) => void },
) => Promise<unknown>

function cloudCustomerRoute(teamId: string) {
  return `/teams/${encodeURIComponent(teamId)}/mexerica-cloud`
}

export function createCloudCustomerApi(request: AtlasCall = call) {
  return {
    async read(teamId: string, selection?: CloudCustomerSelection): Promise<CloudCustomerAnswer> {
      const query = new URLSearchParams()

      if (selection) {
        query.set('audience', selection.audience)
        query.set('people', String(selection.people))
        query.set('interval', selection.interval)
      }

      const search = query.toString()
      const suffix = search ? `?${search}` : ''
      let status: number | undefined

      try {
        return (await request('GET', `${cloudCustomerRoute(teamId)}${suffix}`, undefined, {
          onHttpError: (next) => {
            status = next
          },
        })) as CloudCustomerAnswer
      } catch (error) {
        if (status === 404) return { kind: 'hidden' }

        throw error
      }
    },

    reserve(teamId: string, body: CloudCustomerReserveRequest) {
      return request(
        'POST',
        `${cloudCustomerRoute(teamId)}/reserve`,
        body,
      ) as Promise<CloudCustomerReserveResult>
    },

    resume(teamId: string, body: CloudCustomerResumeRequest) {
      return request(
        'POST',
        `${cloudCustomerRoute(teamId)}/resume`,
        body,
      ) as Promise<CloudCustomerResumeResult>
    },

    notifyMe(teamId: string) {
      return request(
        'POST',
        `${cloudCustomerRoute(teamId)}/notify-me`,
      ) as Promise<CloudCustomerNotifyResult>
    },

    removeNotification(teamId: string) {
      return request(
        'DELETE',
        `${cloudCustomerRoute(teamId)}/notify-me`,
      ) as Promise<CloudCustomerNotifyResult>
    },
  }
}

const cloudCustomerApi = createCloudCustomerApi()

export const readMexericaCloud = (teamId: string, selection?: CloudCustomerSelection) =>
  cloudCustomerApi.read(teamId, selection)
export const reserveMexericaCloud = (teamId: string, request: CloudCustomerReserveRequest) =>
  cloudCustomerApi.reserve(teamId, request)
export const resumeMexericaCloud = (teamId: string, request: CloudCustomerResumeRequest) =>
  cloudCustomerApi.resume(teamId, request)
export const notifyMeMexericaCloud = (teamId: string) => cloudCustomerApi.notifyMe(teamId)
export const removeMexericaCloudNotification = (teamId: string) =>
  cloudCustomerApi.removeNotification(teamId)
