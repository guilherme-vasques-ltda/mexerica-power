import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { Button } from '../components/ui/button'
import { toast } from '../components/ui/toast'
import { locale, t } from '../i18n'
import { queryKeys } from '../lib/query/keys'

import { catalogDecision } from './mcp-catalog-contract'
import { externalMcpCopy } from './mcp-external-copy'
import { ToolRiskNotice } from './outside-signals/ToolRiskNotice'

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
    <section
      role="group"
      aria-label={t('Authorization required')}
      className="space-y-2 rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm"
    >
      <p className="font-medium">
        {card.server}: {card.ordinary ? externalTool : labels[locale][toolIndex[card.tool]]}
      </p>
      {card.ordinary && (
        <p>
          <code>{card.tool}</code> · {unclassified}
        </p>
      )}
      <p>
        {card.externalRead
          ? externalReadWarning
          : card.afterRead
            ? t(
                'Authorization required — this request came after the Bot read conversations of a project. Check it before allowing.',
              )
            : t('Authorization required')}
      </p>
      <ToolRiskNotice risk={card.risk} />
      <pre
        className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded border border-subtle p-2 text-xs"
        tabIndex={0}
      >
        {JSON.stringify(card.arguments, null, 2)}
      </pre>
      <div className="flex gap-2">
        <Button size="sm" type="button" disabled={pending} onClick={() => choose('allow')}>
          {t('Approve once')}
        </Button>
        <Button
          size="sm"
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={() => choose('reject')}
        >
          {t('Deny')}
        </Button>
      </div>
    </section>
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
