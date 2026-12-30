// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type SkillArchiveTarget = { name: string; version: string }
type Operation = { archived: boolean; mutationId: string }

export type SkillArchiveChange = Operation & { targets: SkillArchiveTarget[] }
export type SkillArchiveStatus = Operation & { names: string[] }

export type SkillArchiveResult = {
  name: string
  status: 'applied' | 'refused' | 'unconfirmed'
}
