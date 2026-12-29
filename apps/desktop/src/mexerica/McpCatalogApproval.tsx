import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useContext } from 'react'

import { CardConversationContext } from '../components/agent/panel/connectCardContext'
import { toast } from '../components/ui/toast'
import { locale, t } from '../i18n'
import { queryKeys } from '../lib/query/keys'

import { ApprovalCard } from './approvals/ApprovalCard'
import { catalogDecision } from './mcp-catalog-contract'
import { externalMcpCopy } from './mcp-external-copy'
import { ToolRiskNotice } from './outside-signals/ToolRiskNotice'
import { PocketCode } from './pocket/PocketCode'

import type { Locale } from '../i18n'
import type { CatalogCard, CatalogChoice } from './mcp-catalog-contract'

const labels: Record<Locale, [string, string, string]> = {
  en: ['Find a library', 'Read documentation', 'Search the public web'],
  'pt-BR': ['Encontrar biblioteca', 'Ler documentação', 'Buscar na internet pública'],
  es: ['Buscar una biblioteca', 'Leer documentación', 'Buscar en la web pública'],
  fr: ['Trouver une bibliothèque', 'Lire la documentation', 'Rechercher sur le web public'],
  id: ['Cari pustaka', 'Baca dokumentasi', 'Telusuri web publik'],
  ja: ['ライブラリを検索', 'ドキュメントを読む', '公開ウェブを検索'],
  ko: ['라이브러리 찾기', '문서 읽기', '공개 웹 검색'],
  th: ['ค้นหาไลบรารี', 'อ่านเอกสาร', 'ค้นหาเว็บสาธารณะ'],
  'zh-CN': ['查找库', '阅读文档', '搜索公开网页'],
  'zh-TW': ['尋找程式庫', '閱讀文件', '搜尋公開網頁'],
  'es-AR': ['Buscar una biblioteca', 'Leer documentación', 'Buscar en la web pública'],
  'pt-PT': ['Encontrar uma biblioteca', 'Ler documentação', 'Pesquisar na web pública'],
  hi: ['लाइब्रेरी खोजें', 'दस्तावेज़ पढ़ें', 'सार्वजनिक वेब पर खोजें'],
  it: ['Trova una libreria', 'Leggi la documentazione', 'Cerca sul web pubblico'],
  bn: ['লাইব্রেরি খুঁজুন', 'ডকুমেন্টেশন পড়ুন', 'পাবলিক ওয়েবে খুঁজুন'],
  ru: ['Найти библиотеку', 'Читать документацию', 'Искать в открытом вебе'],
  ur: ['لائبریری تلاش کریں', 'دستاویزات پڑھیں', 'عوامی ویب پر تلاش کریں'],
  gn: ['Eheka aranduka', 'Emoñe’ẽ kuatiakuéra', 'Eheka web opavavépe'],
  de: ['Bibliothek finden', 'Dokumentation lesen', 'Im öffentlichen Web suchen'],
  pl: ['Znajdź bibliotekę', 'Przeczytaj dokumentację', 'Szukaj w publicznym internecie'],
  uk: ['Знайти бібліотеку', 'Читати документацію', 'Шукати у відкритій мережі'],
}

const toolIndex: Record<CatalogCard['tool'], 0 | 1 | 2> = {
  'resolve-library-id': 0,
  'query-docs': 1,
  firecrawl_search: 2,
}

export function CatalogApprovalPanel({
  card,
  choose,
  pending,
}: {
  card: CatalogCard
  choose: (option: CatalogChoice) => void
  pending?: boolean
}) {
  const [externalTool, unclassified, externalReadWarning] = externalMcpCopy()

  return (
    <ApprovalCard
      className="mb-2"
      name={useContext(CardConversationContext)?.name}
      action={`${card.server}: ${card.ordinary ? externalTool : labels[locale][toolIndex[card.tool]]}`}
      reason={
        card.externalRead
          ? externalReadWarning
          : card.afterRead
            ? t(
                'Authorization required — this request came after the Bot read conversations of a project. Check it before allowing.',
              )
            : undefined
      }
      disabled={pending}
      onAllow={() => choose('allow')}
      onDeny={() => choose('reject')}
    >
      {card.ordinary && (
        <p className="text-[13px] text-main">
          <code>{card.tool}</code> · {unclassified}
        </p>
      )}
      <ToolRiskNotice risk={card.risk} />
      <PocketCode label={t('Input')} value={card.arguments} />
    </ApprovalCard>
  )
}

export function McpCatalogApproval({ teamId, sessionId }: { teamId: string; sessionId: string }) {
  const key = queryKeys.catalogApproval(teamId, sessionId)
  const queryClient = useQueryClient()
  const { data } = useQuery({
    queryKey: key,
    queryFn: async () => (await window.api.agentCatalogApproval(sessionId, teamId)) ?? null,
    refetchInterval: 1500,
    gcTime: 0,
    retry: false,
  })
  const { mutate, isPending } = useMutation({
    mutationFn: ({ card, option }: { card: CatalogCard; option: CatalogChoice }) =>
      window.api.agentCatalogApproval(sessionId, teamId, catalogDecision(card, option)),
    onSuccess: () => {
      queryClient.setQueryData(key, null)
    },
    onError: (err) => {
      toast.apiError(t('Authorization required'), err)
    },
  })

  return data ? (
    <CatalogApprovalPanel
      card={data}
      pending={isPending}
      choose={(option) => mutate({ card: data, option })}
    />
  ) : null
}
