import { matchLocale } from '../../../../src/i18n/languages.ts'

import type { Locale } from '../../../../src/i18n/languages.ts'

type Problem = 'vault' | 'package'

const messages: Record<Locale, Record<Problem, string>> = {
  en: {
    vault:
      'Mexerica Engine is unavailable. Unlock Secret Service for the agent account and share the “mexerica-engine” vault item with this computer.',
    package: 'Mexerica Engine is unavailable. Check the Linux agent installation.',
  },
  'pt-BR': {
    vault:
      'O Mexerica Engine está indisponível. Desbloqueie o Secret Service na conta do agente e compartilhe o item “mexerica-engine” do cofre com este computador.',
    package: 'O Mexerica Engine está indisponível. Verifique a instalação do agente no Linux.',
  },
  es: {
    vault:
      'Mexerica Engine no está disponible. Desbloquea Secret Service en la cuenta del agente y comparte el elemento «mexerica-engine» de la bóveda con este equipo.',
    package: 'Mexerica Engine no está disponible. Revisa la instalación del agente en Linux.',
  },
  fr: {
    vault:
      'Mexerica Engine est indisponible. Déverrouillez Secret Service pour le compte de l’agent et partagez l’élément « mexerica-engine » du coffre avec cet ordinateur.',
    package: 'Mexerica Engine est indisponible. Vérifiez l’installation de l’agent sous Linux.',
  },
  id: {
    vault:
      'Mexerica Engine tidak tersedia. Buka kunci Secret Service untuk akun agen dan bagikan item “mexerica-engine” di brankas dengan komputer ini.',
    package: 'Mexerica Engine tidak tersedia. Periksa instalasi agen di Linux.',
  },
  ja: {
    vault:
      'Mexerica Engine を利用できません。エージェントのアカウントで Secret Service のロックを解除し、保管庫の「mexerica-engine」をこのコンピューターと共有してください。',
    package:
      'Mexerica Engine を利用できません。Linux エージェントが正しくインストールされているか確認してください。',
  },
  ko: {
    vault:
      'Mexerica Engine을 사용할 수 없습니다. 에이전트 계정에서 Secret Service의 잠금을 해제하고 보관함의 “mexerica-engine” 항목을 이 컴퓨터와 공유하세요.',
    package: 'Mexerica Engine을 사용할 수 없습니다. Linux 에이전트 설치 상태를 확인하세요.',
  },
  th: {
    vault:
      'ไม่สามารถใช้ Mexerica Engine ได้ โปรดปลดล็อก Secret Service สำหรับบัญชีเอเจนต์ แล้วแชร์รายการ “mexerica-engine” ในคลังลับกับคอมพิวเตอร์เครื่องนี้',
    package: 'ไม่สามารถใช้ Mexerica Engine ได้ โปรดตรวจสอบการติดตั้งเอเจนต์บน Linux',
  },
  'zh-CN': {
    vault:
      'Mexerica Engine 不可用。请为代理程序账户解锁 Secret Service，并将保管库中的“mexerica-engine”项共享给此电脑。',
    package: 'Mexerica Engine 不可用。请检查 Linux 代理程序的安装情况。',
  },
  'zh-TW': {
    vault:
      '無法使用 Mexerica Engine。請為代理程式帳號解鎖 Secret Service，並將保管庫中的「mexerica-engine」項目分享給這部電腦。',
    package: '無法使用 Mexerica Engine。請檢查 Linux 代理程式的安裝狀態。',
  },
}

export function vpsMessage(problem: Problem): string {
  const { LC_ALL, LC_MESSAGES, LANG } = process.env
  const tag = (LC_ALL || LC_MESSAGES || LANG || '').split(/[.@]/u)[0] ?? ''
  const locale = matchLocale(tag.replaceAll('_', '-')) ?? 'en'

  return messages[locale][problem]
}
