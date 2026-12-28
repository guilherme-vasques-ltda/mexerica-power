import { Trash2 } from 'lucide-react'

import { api } from '../../api'
import { t } from '../../i18n/index.ts'

import type { ContextMenuItem } from '../../components/ContextMenu'
import type { HelmReleaseItem } from '../../types'

export type BaseProps<T> = {
  filter: string
  refreshKey: number
  onSelect: (row: T) => void
  onCount: (n: number) => void
  onLoading?: (loading: boolean) => void
}

export type NamespacedProps<T> = BaseProps<T> & {
  namespace: string
}

export type DeleteTarget = {
  kind: string
  namespace: string | null
  name: string
  apiVersion?: string
}

export type RowActionFactory<T> = (row: T, context: string) => ContextMenuItem[]

const deleteTargetFor =
  (kind: string) =>
  (r: { name: string; namespace?: string }): DeleteTarget => ({
    kind,
    namespace: r.namespace ?? null,
    name: r.name,
  })

export const cronJobDeleteTarget = deleteTargetFor('CronJob')
export const networkPolicyDeleteTarget = deleteTargetFor('NetworkPolicy')
export const serviceAccountDeleteTarget = deleteTargetFor('ServiceAccount')
export const roleDeleteTarget = deleteTargetFor('Role')
export const roleBindingDeleteTarget = deleteTargetFor('RoleBinding')
export const clusterRoleDeleteTarget = deleteTargetFor('ClusterRole')
export const clusterRoleBindingDeleteTarget = deleteTargetFor('ClusterRoleBinding')
export const persistentVolumeDeleteTarget = deleteTargetFor('PersistentVolume')
export const persistentVolumeClaimDeleteTarget = deleteTargetFor('PersistentVolumeClaim')
export const crdDeleteTarget = deleteTargetFor('CustomResourceDefinition')

export const helmReleaseActions: RowActionFactory<HelmReleaseItem> = (release, context) => [
  {
    key: 'uninstall-helm-release',
    label: t('Uninstall Helm release'),
    icon: Trash2,
    destructive: true,
    confirm: t(
      'Uninstall Helm release "{name}"? This will remove the resources managed by this release.',
      { name: `${release.namespace}/${release.name}` },
    ),
    onSelect: async () => {
      await api.uninstallHelmRelease(context, release.namespace, release.name)
    },
  },
]

export function includes(haystack: unknown, needle: string): boolean {
  if (!needle) return true
  if (Array.isArray(haystack)) return haystack.some((v) => includes(v, needle))
  if (typeof haystack === 'string') return haystack.toLowerCase().includes(needle)
  if (typeof haystack === 'number' || typeof haystack === 'boolean') {
    return String(haystack).toLowerCase().includes(needle)
  }

  return false
}
