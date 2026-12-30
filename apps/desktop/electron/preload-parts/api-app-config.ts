// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ipcRenderer } from 'electron'

import { LEGAL_CONSENT_CHANGED } from '../../shared/mexerica/legal-consent'
import { OPENING_SHOWN } from '../../shared/mexerica/opening'
import { WEB_BASE_URL } from '../web-base-url'

import { getBootSendDiagnostics, getBootSendUsageData } from './boot-config'

import type { LegalConsentUpdateInput, LegalDocId } from '../../shared/mexerica/legal-consent'
import type { PendingQuestionIndicator } from '../../shared/mexerica/question-indicator.ts'
import type { UserInfo } from '../auth-status'
import type { LoginItemState } from '../main/login-item'

// Resolved in the main process, where process.env exists, and handed to the
// renderer as plain values. Synchronous on purpose: the renderer reads the base
// URL inside link-rendering paths that cannot await.
export const appConfigApi = {
  bootState: () => ipcRenderer.invoke('app:bootState'),
  onAuthUserUpdated: (listener: (user: UserInfo) => void): (() => void) => {
    const handler = (_event: unknown, user: UserInfo) => listener(user)

    ipcRenderer.on('auth:userUpdated', handler)

    return () => ipcRenderer.off('auth:userUpdated', handler)
  },
  authMayLeave: (): Promise<boolean> => ipcRenderer.invoke('auth:mayLeave'),
  onAccountLeft: (listener: () => void): (() => void) => {
    const handler = () => listener()

    ipcRenderer.on('account:left', handler)

    return () => ipcRenderer.off('account:left', handler)
  },
  appRequestNotifications: () => ipcRenderer.invoke('app:requestNotifications'),
  appOpenNotificationSettings: () => ipcRenderer.invoke('app:openNotificationSettings'),
  appOpenScreenRecordingSettings: () => ipcRenderer.invoke('app:openScreenRecordingSettings'),
  appMacPermissions: () => ipcRenderer.invoke('app:macPermissions'),
  appAskMacPermission: (permission: string) =>
    ipcRenderer.invoke('app:askMacPermission', permission),
  appRevealMacApp: () => ipcRenderer.invoke('app:revealMacApp'),
  appRelaunch: () => ipcRenderer.invoke('app:relaunch'),
  authAIConsent: () => ipcRenderer.invoke('auth:aiConsent'),
  authSetAIConsent: (accepted: boolean) => ipcRenderer.invoke('auth:setAIConsent', accepted),
  mexericaOpeningShown: () => ipcRenderer.send(OPENING_SHOWN),
  mexericaLegalConsentRead: () => ipcRenderer.invoke('mexerica:legalConsentRead'),
  mexericaLegalConsentSave: (input: LegalConsentUpdateInput) =>
    ipcRenderer.invoke('mexerica:legalConsentSave', input),
  mexericaLegalDocumentRead: (doc: LegalDocId, lang?: string) =>
    ipcRenderer.invoke('mexerica:legalDocumentRead', doc, lang),
  onMexericaLegalConsentChanged: (listener: () => void): (() => void) => {
    const handler = () => listener()

    ipcRenderer.on(LEGAL_CONSENT_CHANGED, handler)

    return () => ipcRenderer.off(LEGAL_CONSENT_CHANGED, handler)
  },
  // "Send crash reports and usage data" (main process owns the setting).
  sendDiagnostics: (): boolean => getBootSendDiagnostics(),
  // Whether usage data is sent: the setting is on and the backend is Nuphos Cloud.
  sendUsageData: (): boolean => getBootSendUsageData(),
  setSendDiagnostics: (send: boolean): Promise<boolean> =>
    ipcRenderer.invoke('diagnostics:set', send),
  onSendUsageDataChanged: (listener: (send: boolean) => void): (() => void) => {
    const handler = (_event: unknown, send: boolean) => listener(send)

    ipcRenderer.on('diagnostics:changed', handler)

    return () => ipcRenderer.off('diagnostics:changed', handler)
  },
  appGetAppIcon: (): Promise<string> => ipcRenderer.invoke('app:getAppIcon'),
  appSetAppIcon: (icon: string): Promise<void> => ipcRenderer.invoke('app:setAppIcon', icon),
  appSetDockBadge: (count: number): Promise<void> => ipcRenderer.invoke('app:setDockBadge', count),
  mexericaQuestionIndicator: (value: PendingQuestionIndicator | null): Promise<void> =>
    ipcRenderer.invoke('mexerica:questionIndicator', value),
  appGetLoginItem: (): Promise<LoginItemState> => ipcRenderer.invoke('app:getLoginItem'),
  appSetLoginItem: (openAtLogin: boolean): Promise<LoginItemState> =>
    ipcRenderer.invoke('app:setLoginItem', openAtLogin),
  webBaseUrl: WEB_BASE_URL,
}
