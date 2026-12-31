// The only words the server writes into Linear, in every language the apps ship. Fixed sentences:
// never anything said in a conversation.
import type { SupportedLanguage } from '@/mexerica/error-copy'

type Copy = { title: string; partly: string; finished: string }

const COPY: Record<SupportedLanguage, Copy> = {
  en: {
    title: 'Task in Mexerica',
    partly: 'Part of the work was merged. This issue stays open.',
    finished: 'The task finished without a pull request. This issue stays open.',
  },
  'pt-BR': {
    title: 'Trabalho no Mexerica',
    partly: 'Parte do trabalho foi integrada. Esta issue continua aberta.',
    finished: 'O trabalho terminou sem pull request. Esta issue continua aberta.',
  },
  'pt-PT': {
    title: 'Trabalho no Mexerica',
    partly: 'Parte do trabalho foi integrada. Esta issue continua aberta.',
    finished: 'O trabalho terminou sem pull request. Esta issue continua aberta.',
  },
  es: {
    title: 'Trabajo en Mexerica',
    partly: 'Se integró parte del trabajo. Esta issue sigue abierta.',
    finished: 'El trabajo terminó sin pull request. Esta issue sigue abierta.',
  },
  'es-AR': {
    title: 'Trabajo en Mexerica',
    partly: 'Se integró parte del trabajo. Esta issue sigue abierta.',
    finished: 'El trabajo terminó sin pull request. Esta issue sigue abierta.',
  },
  fr: {
    title: 'Tâche dans Mexerica',
    partly: 'Une partie du travail a été fusionnée. Cette issue reste ouverte.',
    finished: 'La tâche s’est terminée sans pull request. Cette issue reste ouverte.',
  },
  it: {
    title: 'Attività in Mexerica',
    partly: 'Parte del lavoro è stata integrata. Questa issue resta aperta.',
    finished: 'L’attività è terminata senza pull request. Questa issue resta aperta.',
  },
  de: {
    title: 'Aufgabe in Mexerica',
    partly: 'Ein Teil der Arbeit wurde zusammengeführt. Dieses Issue bleibt offen.',
    finished: 'Die Aufgabe wurde ohne Pull-Request beendet. Dieses Issue bleibt offen.',
  },
  pl: {
    title: 'Zadanie w Mexerica',
    partly: 'Część pracy została scalona. To zgłoszenie pozostaje otwarte.',
    finished: 'Zadanie zakończyło się bez pull requesta. To zgłoszenie pozostaje otwarte.',
  },
  ru: {
    title: 'Задача в Mexerica',
    partly: 'Часть работы объединена. Эта задача в Linear остаётся открытой.',
    finished: 'Работа завершена без pull request. Эта задача в Linear остаётся открытой.',
  },
  uk: {
    title: 'Завдання в Mexerica',
    partly: 'Частину роботи злито. Це завдання в Linear залишається відкритим.',
    finished: 'Роботу завершено без pull request. Це завдання в Linear залишається відкритим.',
  },
  hi: {
    title: 'Mexerica में कार्य',
    partly: 'काम का एक हिस्सा मर्ज हो गया है। यह issue खुला रहेगा।',
    finished: 'कार्य बिना pull request के पूरा हुआ। यह issue खुला रहेगा।',
  },
  bn: {
    title: 'Mexerica-তে কাজ',
    partly: 'কাজের একটি অংশ মার্জ হয়েছে। এই issue খোলা থাকবে।',
    finished: 'কাজটি কোনো pull request ছাড়াই শেষ হয়েছে। এই issue খোলা থাকবে।',
  },
  ur: {
    title: 'Mexerica میں کام',
    partly: 'کام کا ایک حصہ ضم ہو گیا ہے۔ یہ issue کھلا رہے گا۔',
    finished: 'کام pull request کے بغیر مکمل ہوا۔ یہ issue کھلا رہے گا۔',
  },
  gn: {
    title: 'Tembiapo Mexerica-pe',
    partly: 'Tembiapo pehẽngue oñembojoaju. Ko issue opyta ijepe’a.',
    finished: 'Tembiapo oñemohu’ã pull request’ỹre. Ko issue opyta ijepe’a.',
  },
  id: {
    title: 'Tugas di Mexerica',
    partly: 'Sebagian pekerjaan sudah digabungkan. Issue ini tetap terbuka.',
    finished: 'Tugas selesai tanpa pull request. Issue ini tetap terbuka.',
  },
  ja: {
    title: 'Mexericaのタスク',
    partly: '作業の一部がマージされました。このissueはオープンのままです。',
    finished: 'タスクはプルリクエストなしで完了しました。このissueはオープンのままです。',
  },
  ko: {
    title: 'Mexerica 작업',
    partly: '작업의 일부가 병합되었습니다. 이 이슈는 열린 상태로 남습니다.',
    finished: '작업이 풀 리퀘스트 없이 끝났습니다. 이 이슈는 열린 상태로 남습니다.',
  },
  th: {
    title: 'งานใน Mexerica',
    partly: 'งานบางส่วนถูกรวมแล้ว issue นี้ยังคงเปิดอยู่',
    finished: 'งานเสร็จสิ้นโดยไม่มี pull request issue นี้ยังคงเปิดอยู่',
  },
  'zh-Hans': {
    title: 'Mexerica 中的任务',
    partly: '部分工作已合并。此 issue 保持打开。',
    finished: '任务已完成，但没有拉取请求。此 issue 保持打开。',
  },
  'zh-Hant': {
    title: 'Mexerica 中的任務',
    partly: '部分工作已合併。此 issue 維持開啟。',
    finished: '任務已完成，但沒有提取要求。此 issue 維持開啟。',
  },
}

export const syncText = (language: SupportedLanguage, key: keyof Copy) => COPY[language][key]
