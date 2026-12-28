import type { CanvaBindResult, CanvaIntegration } from '../../shared/types/canva.ts'
import type { BindingShare } from '../lib/bindingShare.ts'

export type WindowCanvaApi = {
  atlasListCanvaIntegrations(teamId: string): Promise<CanvaIntegration[]>
  atlasStartCanvaOAuth(teamId: string, share?: BindingShare): Promise<CanvaBindResult>
  atlasCancelCanvaOAuth(teamId: string): Promise<void>
  atlasUnbindCanvaIntegration(teamId: string, integrationId: string): Promise<void>
}
