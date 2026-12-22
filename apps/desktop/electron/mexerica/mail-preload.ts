// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ipcRenderer } from 'electron'

import type { MailDownload, MailOp, MailUpload } from '../../shared/mexerica/mail-contract'

export const mailPreloadApi = {
  mexericaMail: (userId: string, teamId: string, op: MailOp) =>
    ipcRenderer.invoke('mexerica:mail', userId, teamId, op),
  mexericaMailAttach: (userId: string, teamId: string, file: MailUpload) =>
    ipcRenderer.invoke('mexerica:mailAttach', userId, teamId, file),
  mexericaMailDownload: (userId: string, teamId: string, file: MailDownload) =>
    ipcRenderer.invoke('mexerica:mailDownload', userId, teamId, file),
}
