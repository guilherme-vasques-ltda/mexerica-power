import { useMutation, useQuery } from '@tanstack/react-query'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { otherComputers } from './computers'

import type {
  DeviceAppAccess,
  DeviceAppDecision,
  DeviceAppId,
  DeviceDestinationApp,
} from './contract'

const CAPABILITIES_MS = 5 * 60 * 1000
const DEVICE_APPS_KEY = 'mexerica-device-apps'

const keys = {
  capabilities: (userId: string | undefined) =>
    ['user', userId, DEVICE_APPS_KEY, 'capabilities'] as const,
  thisMac: (userId: string | undefined) => ['user', userId, DEVICE_APPS_KEY, 'this-mac'] as const,
  computers: (teamId: string, userId: string | undefined) =>
    ['team', teamId, DEVICE_APPS_KEY, 'computers', userId] as const,
  grants: (teamId: string, userId: string | undefined, botId: string) =>
    ['team', teamId, DEVICE_APPS_KEY, 'grants', userId, botId] as const,
  destinations: (userId: string | undefined, app: DeviceDestinationApp) =>
    ['user', userId, DEVICE_APPS_KEY, 'destinations', app] as const,
}

/** What the server announces; none from an old server, one with it off, or until it answers. */
export function useDeviceAppsCapabilities() {
  const user = useCurrentUser()

  return useQuery(
    {
      queryKey: keys.capabilities(user?.id),
      queryFn: () => window.api.mexericaDeviceAppsCapabilities(),
      staleTime: CAPABILITIES_MS,
      retry: false,
      enabled: Boolean(user?.id),
    },
    queryClient,
  )
}

export function useDeviceAppComputers(teamId: string, enabled: boolean) {
  const userId = useCurrentUser()?.id

  return useQuery(
    {
      queryKey: keys.computers(teamId, userId),
      queryFn: async () => {
        const [{ deviceId }, { devices }] = await Promise.all([
          api.deviceGetIdentity(),
          api.boxListDevices({ teamId }),
        ])

        if (!userId || !deviceId) throw new Error('Missing computer identity')

        return otherComputers(devices, userId, deviceId)
      },
      enabled: Boolean(enabled && userId && teamId),
      gcTime: 0,
      refetchInterval: 15_000,
    },
    queryClient,
  )
}

/** This Mac and what macOS allows, read again whenever the window comes back to the front. */
export function useThisMac(enabled: boolean) {
  const user = useCurrentUser()

  return useQuery(
    {
      queryKey: keys.thisMac(user?.id),
      queryFn: () => window.api.mexericaDeviceAppsThisMac(),
      enabled: enabled && Boolean(user?.id),
      staleTime: 0,
      refetchOnWindowFocus: 'always',
      retry: false,
    },
    queryClient,
  )
}

export function useDeviceAppGrants(teamId: string, botId: string) {
  const user = useCurrentUser()

  return useQuery(
    {
      queryKey: keys.grants(teamId, user?.id, botId),
      queryFn: () => window.api.mexericaDeviceAppsGrants(botId),
      enabled: Boolean(user?.id && botId),
    },
    queryClient,
  )
}

export function useSetDeviceAppGrant(teamId: string, botId: string, deviceId: string) {
  const user = useCurrentUser()

  return useMutation(
    {
      mutationFn: ({ app, access }: { app: DeviceAppId; access: DeviceAppAccess }) =>
        window.api.mexericaDeviceAppsSetGrant({ botId, deviceId, app, access }),
      onError: (err) => toast.apiError(t('Could not change this access'), err),
      onSettled: () =>
        queryClient.invalidateQueries({ queryKey: keys.grants(teamId, user?.id, botId) }),
    },
    queryClient,
  )
}

/** The system's prompt for one app, only from a click; what macOS says afterwards is read again. */
export function useAskSystem() {
  const user = useCurrentUser()

  return useMutation(
    {
      mutationFn: (app: DeviceAppId) => window.api.mexericaDeviceAppsRequestAccess(app),
      onSuccess: (status) => {
        if (status === 'not_in_front') toast.error(t('Bring Mexerica to the front and try again'))
      },
      onError: (err) => toast.apiError(t('Could not ask macOS'), err),
      onSettled: () => queryClient.invalidateQueries({ queryKey: keys.thisMac(user?.id) }),
    },
    queryClient,
  )
}

/** This Mac's writable calendars or lists, read again when the window comes back to the front. */
export function useDeviceDestinations(app: DeviceDestinationApp) {
  const user = useCurrentUser()

  return useQuery(
    {
      queryKey: keys.destinations(user?.id, app),
      queryFn: () => window.api.mexericaDeviceAppsDestinations(app),
      enabled: Boolean(user?.id),
      staleTime: 0,
      refetchOnWindowFocus: 'always',
      retry: false,
    },
    queryClient,
  )
}

export function useReleaseDestination(app: DeviceDestinationApp) {
  const user = useCurrentUser()

  return useMutation(
    {
      mutationFn: async ({ targets, on }: { targets: string[]; on: boolean }) => {
        if (!(await window.api.mexericaDeviceAppsRelease(app, targets, on)))
          throw new Error(t('Could not change this access'))
      },
      onError: (err) => toast.apiError(t('Could not change this access'), err),
      onSettled: () =>
        queryClient.invalidateQueries({ queryKey: keys.destinations(user?.id, app) }),
    },
    queryClient,
  )
}

export function openSystemSettings(app: DeviceAppId) {
  void window.api.mexericaDeviceAppsOpenSettings(app).catch((err: unknown) => {
    toast.apiError(t('Could not open macOS settings'), err)
  })
}

export function useDecideDeviceAppCard(cardId: string) {
  return useMutation(
    {
      mutationFn: (decision: DeviceAppDecision) =>
        window.api.mexericaDeviceAppsDecide(cardId, decision),
      onError: (err) => toast.apiError(t('Could not answer this request'), err),
    },
    queryClient,
  )
}
