import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { ACCOUNT_DEVICES_VERSION, PERSONAL_COMPUTERS_VERSION } from './contract'

import type {
  AccountDevice,
  DeviceAppDecision,
  DeviceAppId,
  DeviceAppsCapabilities,
  DeviceDestinationApp,
} from './contract'

const CAPABILITIES_MS = 5 * 60 * 1000
const DEVICE_APPS_KEY = 'mexerica-device-apps'

/** Other devices are never read again on their own nor shown from an earlier visit. */
const ASKED_ONLY = {
  staleTime: Infinity,
  gcTime: 0,
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const

const keys = {
  capabilities: (userId: string | undefined) =>
    ['user', userId, DEVICE_APPS_KEY, 'capabilities'] as const,
  thisMac: (userId: string | undefined) => ['user', userId, DEVICE_APPS_KEY, 'this-mac'] as const,
  grants: (teamId: string, userId: string | undefined) =>
    ['team', teamId, DEVICE_APPS_KEY, 'grants', userId] as const,
  devices: (teamId: string, userId: string, withPhones: boolean) =>
    ['team', teamId, DEVICE_APPS_KEY, 'devices', userId, withPhones] as const,
  status: (teamId: string, userId: string, deviceId: string | undefined, listedAt: number) =>
    ['team', teamId, DEVICE_APPS_KEY, 'status', userId, deviceId, listedAt] as const,
  skyberga: (teamId: string, userId: string | undefined, deviceId: string | undefined) =>
    ['team', teamId, DEVICE_APPS_KEY, 'skyberga', userId, deviceId] as const,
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

/** This Mac and what macOS allows, read again whenever the window comes back to the front. */
export function useThisMac() {
  const user = useCurrentUser()

  return useQuery(
    {
      queryKey: keys.thisMac(user?.id),
      queryFn: () => window.api.mexericaDeviceAppsThisMac(),
      enabled: Boolean(user?.id),
      staleTime: 0,
      refetchOnWindowFocus: 'always',
      retry: false,
    },
    queryClient,
  )
}

/** Skyberga's own chat on this computer, or null where there is none. */
export function useSkybergaChat(teamId: string, deviceId: string | undefined) {
  const user = useCurrentUser()

  return useQuery(
    {
      queryKey: keys.skyberga(teamId, user?.id, deviceId),
      queryFn: () => window.api.mexericaDeviceAppsSkyberga(teamId, user?.id ?? '', deviceId ?? ''),
      staleTime: Infinity,
      retry: false,
      enabled: Boolean(user?.id && deviceId),
    },
    queryClient,
  )
}

/** Every access the person saved, for all their Bots and devices. */
export function useDeviceAppGrants(teamId: string) {
  const user = useCurrentUser()

  return useQuery(
    {
      queryKey: keys.grants(teamId, user?.id),
      queryFn: () => window.api.mexericaDeviceAppsGrants(),
      retry: false,
      enabled: Boolean(user?.id),
    },
    queryClient,
  )
}

/** Reads the saved access again from the server, instead of trusting what the screen asked for. */
export function useRefreshGrants(teamId: string) {
  const user = useCurrentUser()

  return () => queryClient.invalidateQueries({ queryKey: keys.grants(teamId, user?.id) })
}

/**
 * The person's other computers and phones, read when the screen opens and when they ask again;
 * nothing is kept after the screen closes. An older server lists only the computers.
 */
export function useOwnDevices(teamId: string, capabilities: DeviceAppsCapabilities) {
  const userId = useCurrentUser()?.id ?? ''
  const withPhones = capabilities.accountDevices === ACCOUNT_DEVICES_VERSION
  const listed = withPhones || capabilities.personalComputers === PERSONAL_COMPUTERS_VERSION

  return useQuery(
    {
      queryKey: keys.devices(teamId, userId, withPhones),
      queryFn: (): Promise<AccountDevice[]> =>
        withPhones
          ? window.api.mexericaDeviceAppsAccountDevices(teamId, userId)
          : window.api.mexericaDeviceAppsPersonalComputers(teamId, userId),
      enabled: listed && Boolean(userId),
      ...ASKED_ONLY,
    },
    queryClient,
  )
}

/**
 * What macOS allows on another of the person's Macs, asked of that Mac when it is chosen and again
 * each time the list is read (`listedAt`), so its apps never contradict the list.
 */
export function useOtherMacStatus(
  teamId: string,
  deviceId: string | undefined,
  listedAt: number,
  enabled: boolean,
) {
  const userId = useCurrentUser()?.id ?? ''

  return useQuery(
    {
      queryKey: keys.status(teamId, userId, deviceId, listedAt),
      queryFn: () => window.api.mexericaDeviceAppsStatus(teamId, userId, deviceId ?? ''),
      enabled: enabled && Boolean(userId && deviceId),
      ...ASKED_ONLY,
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
