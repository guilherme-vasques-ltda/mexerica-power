// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

/** Language is saved independently of the profile open on another device. */
export type ProfileUpdate =
  { name: string; username: string; avatarURL: string } | { language: string }
