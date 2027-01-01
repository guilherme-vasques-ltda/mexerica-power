import { authSession } from '../electron/auth-session.ts'

import { API_ORIGIN } from './api-origin.ts'

export const DEFAULT_API_URL = API_ORIGIN

authSession.start(API_ORIGIN)

export const apiUrl = () => API_ORIGIN
export const isApprovedBoxOrigin = () => true
export const isNuphosCloud = () => true
export const deviceRegistrationAllowed = () => false
export const setApiUrl = () => API_ORIGIN
export const saveBackend = () => undefined
export const setAccountSession = (api: string, token: string | null, userId: string | null) =>
  authSession.use(api, token, userId)
