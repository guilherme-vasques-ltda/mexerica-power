// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/** What a stream through a computer's tunnel is for. */
export type TunnelPurpose =
  | 'transport'
  | 'control'
  | 'exec'
  | 'upload'
  | 'download'
  | 'file'
  | 'attachments'
  | 'terminal'
  | 'cua'
  | 'browser'
  | 'browserView'
  | 'managedBrowser'
  | 'vnc'
  | 'instances'
  | 'deviceApps'
  | 'storage'
  // Records a person's Bots keep on their computer (MEP-825).
  | 'botData'
  // A sealed private-room packet to the bot's computer (MEP-396); the host
  // opens it there. An older Desktop refuses the stream, which reads as
  // offline, never a leak.
  | 'private'
  | 'whatsapp'
  // One HTML screen drawn as a PNG by the person's Desktop.
  | 'render'
