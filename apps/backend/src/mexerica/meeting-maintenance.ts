import { AppError } from '@/lib/errors'
import { matchMeetingLocale } from '@/lib/meetings/notice'

import type { MeetingLocale } from '@/lib/meetings/notice'

const messages: Record<MeetingLocale, string> = {
  en: 'New meeting joins are paused for maintenance.',
  'pt-BR': 'Novas entradas em reuniões estão suspensas para manutenção.',
  es: 'Las nuevas entradas a reuniones están suspendidas por mantenimiento.',
  fr: 'Les nouvelles entrées en réunion sont suspendues pour maintenance.',
  'zh-CN': '维护期间暂停加入新的会议。',
  'zh-TW': '維護期間暫停加入新的會議。',
  ja: 'メンテナンスのため、会議への新規参加を一時停止しています。',
  ko: '유지보수로 인해 새 회의 참가가 일시 중지되었습니다.',
  th: 'ระงับการเข้าร่วมการประชุมใหม่ชั่วคราวเพื่อการบำรุงรักษา',
  id: 'Bergabung ke rapat baru dijeda untuk pemeliharaan.',
}

export function meetingJoinsPausedError(locale?: string): AppError {
  return new AppError(503, 'meeting_new_joins_paused', messages[matchMeetingLocale(locale)])
}
