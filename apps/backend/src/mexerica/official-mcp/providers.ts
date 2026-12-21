import { config } from '@/config'

import { contyHimetricaDinzoProviders } from './providers-conty-himetrica-dinzo'
import titanosReadTools from './titanos-read-tools.json'

import type { OfficialMcpProvider, OfficialMcpProviderId } from './provider-types'

export type { OfficialMcpProvider, OfficialMcpProviderId } from './provider-types'

const TITANOS_ORIGIN = 'https://www.titanos.com.br'
const HELIUM10_ISSUER = 'https://h10api.pacvue.com/authhub/api/scenarios/mcp'
const HELIUM10_AUTH = 'https://members.helium10.com/authhub/api/scenarios/mcp'

/**
 * The official remote MCP servers a person can sign in to with their own account (MEP-1032).
 * Every address and endpoint is fixed here: discovery at sign-in only confirms the provider still
 * publishes exactly these, and nothing a client sends can point the flow anywhere else.
 */
export const OFFICIAL_MCP_PROVIDERS: Readonly<Record<OfficialMcpProviderId, OfficialMcpProvider>> =
  {
    titanos: {
      id: 'titanos',
      name: 'Titanos',
      resource: `${TITANOS_ORIGIN}/api/mcp`,
      protectedResourceMetadata: `${TITANOS_ORIGIN}/.well-known/oauth-protected-resource/api/mcp`,
      authorizationServerMetadata: `${TITANOS_ORIGIN}/.well-known/oauth-authorization-server`,
      issuer: TITANOS_ORIGIN,
      authorize: `${TITANOS_ORIGIN}/api/mcp/oauth/authorize`,
      token: `${TITANOS_ORIGIN}/api/mcp/oauth/token`,
      register: `${TITANOS_ORIGIN}/api/mcp/oauth/register`,
      revoke: `${TITANOS_ORIGIN}/api/mcp/oauth/revoke`,
      issInResponse: true,
      scopes: [
        'agents:read',
        'creative:skills:read',
        'mining:consultas:read',
        'mining:top_sellers:read',
        'mining:keywords_rank:read',
        'cadastros:produtos_pesquisa:read',
        'cadastros:fornecedores_pesquisa:read',
        'titanos:cadastros:produtos:read',
        'titanos:cadastros:fornecedores:read',
        'titanos:cadastros:marcas:read',
        'titanos:cadastros:categorias:read',
        'titanos:cadastros:ncm_tributacao:read',
        'seller:connections:read',
        'seller:listings:read',
        'seller:inventory:read',
        'seller:orders:read',
        'seller:reports:read',
        'seller:finances:read',
        'seller:costs:read',
        'support:tickets:read',
        'amazon:brands:read',
        'ads:connections:read',
        'ads:campaigns:read',
        'ads:reports:read',
        'experiments:read',
        'olist:connections:read',
        'olist:catalog:read',
        'olist:orders:read',
        'olist:finance:read',
        'olist:documents:read',
        'olist:crm:read',
        'bling:connections:read',
        'bling:catalog:read',
        'bling:stock:read',
        'bling:orders:read',
        'bling:crm:read',
        'bling:logistics:read',
        'importacoes:processos:read',
        'importacoes:parceiros:read',
        'importacoes:empresas:read',
        'importacoes:radar:read',
        'meli:connections:read',
        'meli:items:read',
        'meli:catalog:read',
        'meli:inventory:read',
        'meli:prices:read',
        'meli:finance:read',
        'meli:claims:read',
        'meli:messages:read',
        'meli:questions:read',
        'meli:orders:read',
        'meli:logistics:read',
        'meli:ads:read',
        'meli:metrics:read',
        'meli:quality:read',
        'meli:reputation:read',
        'meli:reviews:read',
        'meli:official_store:read',
        'meli:faturador:read',
        'shopee:connections:read',
        'shopee:items:read',
        'shopee:catalog:read',
        'shopee:orders:read',
        'shopee:invoices:read',
        'shopee:logistics:read',
        'shopee:finance:read',
        'shopee:returns:read',
        'shopee:marketing:read',
        'shopee:account_health:read',
        'shopee:ads:read',
      ],
      broadOnly: false,
      readTools: new Set([
        ...titanosReadTools,
        'titanos_list_tool_domains',
        'titanos_search_tools',
        'titanos_describe_tool',
      ]),
      dispatchTool: {
        name: 'titanos_call_tool',
        argument: 'name',
        local: new Set(titanosReadTools),
      },
    },
    otto: {
      id: 'otto',
      name: 'Otto Doti',
      resource: 'https://mcp.otto.doti.gg/mcp',
      protectedResourceMetadata:
        'https://mcp.otto.doti.gg/.well-known/oauth-protected-resource/mcp',
      authorizationServerMetadata: 'https://otto.doti.gg/.well-known/oauth-authorization-server',
      issuer: 'https://otto.doti.gg',
      authorize: 'https://otto.doti.gg/oauth/mcp/authorize',
      token: 'https://otto.doti.gg/api/oauth/mcp/token',
      register: 'https://otto.doti.gg/api/oauth/mcp/register',
      revoke: 'https://otto.doti.gg/api/oauth/mcp/revoke',
      issInResponse: false,
      scopes: ['content:read', 'offline_access'],
      broadOnly: false,
      readTools: new Set(),
    },
    visor: {
      id: 'visor',
      name: 'Visor Finance',
      resource: 'https://mcp.visorfinance.app',
      protectedResourceMetadata:
        'https://mcp.visorfinance.app/.well-known/oauth-protected-resource',
      authorizationServerMetadata:
        'https://dashboard.visorfinance.app/.well-known/oauth-authorization-server',
      issuer: 'https://dashboard.visorfinance.app',
      authorize: 'https://dashboard.visorfinance.app/oauth/authorize',
      token: 'https://dashboard.visorfinance.app/oauth/token',
      register: 'https://dashboard.visorfinance.app/oauth/register',
      revoke: 'https://dashboard.visorfinance.app/oauth/revoke',
      issInResponse: false,
      scopes: ['mcp:read'],
      broadOnly: false,
      readTools: new Set(),
    },
    higgsfield: {
      id: 'higgsfield',
      name: 'Higgsfield',
      resource: 'https://mcp.higgsfield.ai/mcp',
      protectedResourceMetadata:
        'https://mcp.higgsfield.ai/.well-known/oauth-protected-resource/mcp',
      authorizationServerMetadata:
        'https://higgsfield.ai/.well-known/oauth-authorization-server/_clerk',
      issuer: 'https://higgsfield.ai/_clerk',
      authorize: 'https://higgsfield.ai/_clerk/oauth/authorize',
      token: 'https://higgsfield.ai/_clerk/oauth/token',
      register: 'https://higgsfield.ai/_clerk/oauth/register',
      revoke: 'https://higgsfield.ai/_clerk/oauth/token/revoke',
      issInResponse: true,
      scopes: ['openid', 'email', 'offline_access'],
      broadOnly: true,
      readTools: new Set(),
    },
    helium10: {
      id: 'helium10',
      name: 'Helium 10',
      resource: 'https://mcp.helium10.com/mcp',
      protectedResourceMetadata:
        'https://mcp.helium10.com/.well-known/oauth-protected-resource/mcp',
      authorizationServerMetadata:
        'https://h10api.pacvue.com/.well-known/oauth-authorization-server/authhub/api/scenarios/mcp',
      issuer: HELIUM10_ISSUER,
      authorize: `${HELIUM10_AUTH}/oauth2/authorize`,
      token: `${HELIUM10_AUTH}/oauth2/token`,
      register: `${HELIUM10_AUTH}/connect/register`,
      revoke: `${HELIUM10_AUTH}/oauth2/revoke`,
      issInResponse: false,
      scopes: ['mcp:tools'],
      broadOnly: true,
      // github.com/helium10/Helium10-MCP, "Tool reference": research, tracking and analytics only.
      readTools: new Set([
        'analyze_keywords',
        'get_keywords_by_asin',
        'get_keywords_by_keyword',
        'get_top_keywords',
        'search_amazon_keywords',
        'search_products',
        'search_inactive_products',
        'search_amazon_brand_analytics',
        'list_tracked_keywords',
        'list_tracked_competitor_keywords',
        'get_keywords_rank_history',
        'get_keywords_new_suggestion',
        'get_listing_details',
        'get_listing_score',
        'compare_listings',
        'get_competitor_overview',
        'get_account_profit_and_loss_summary',
        'get_account_profit_and_loss_summary_series',
        'get_account_profit_and_loss_breakdown',
        'get_account_profit_and_loss_breakdown_series',
        'get_product_profit_and_loss_summary',
        'get_product_profit_and_loss_summary_series',
        'get_product_profit_and_loss_breakdown',
        'get_product_profit_and_loss_breakdown_series',
        'get_inventory_values',
        'get_fba_inventory_health_status',
        'get_sales_velocity',
        'get_ads_query_platforms',
        'get_ads_query_list',
        'get_ads_query_schema',
        'get_ads_query_materials',
        'execute_ads_query',
      ]),
    },
    junglescout: {
      id: 'junglescout',
      name: 'Jungle Scout',
      resource: 'https://ai.junglescout.com/mcp',
      protectedResourceMetadata:
        'https://ai.junglescout.com/.well-known/oauth-protected-resource/mcp',
      authorizationServerMetadata:
        'https://ai.junglescout.com/.well-known/oauth-authorization-server',
      issuer: 'https://ai.junglescout.com/',
      authorize: 'https://ai.junglescout.com/authorize',
      token: 'https://ai.junglescout.com/token',
      register: 'https://ai.junglescout.com/register',
      revoke: 'https://ai.junglescout.com/revoke',
      issInResponse: true,
      scopes: ['openid'],
      broadOnly: true,
      // github.com/Junglescout/ai-skills, the Cobalt plugin's MCP tool references: analytics only.
      readTools: new Set([
        'list_orgs',
        'list_org_brands',
        'search_categories_by_name',
        'analyze_categories',
        'analyze_products',
        'analyze_brands',
        'analyze_price_tiers',
        'analyze_attributes',
        'search_keywords_by_asin',
        'search_keywords_by_keyword',
        'get_keyword_search_volume_history',
        'get_keyword_sov',
        'query_sales_estimates',
        'query_org_performance',
      ]),
    },
    keepa: {
      id: 'keepa',
      name: 'Keepa',
      resource: 'https://keepa.com/mcp',
      protectedResourceMetadata: 'https://keepa.com/.well-known/oauth-protected-resource/mcp',
      authorizationServerMetadata: 'https://keepa.com/.well-known/oauth-authorization-server',
      issuer: 'https://keepa.com',
      authorize: 'https://keepa.com/oauth/authorize',
      token: 'https://keepa.com/oauth/token',
      register: 'https://keepa.com/oauth/register',
      revoke: 'https://keepa.com/oauth/revoke',
      issInResponse: true,
      scopes: ['mcp'],
      broadOnly: true,
      readTools: new Set([
        'get_products',
        'get_product_variations',
        'get_product_content',
        'get_product_offers',
        'estimate_fees',
        'get_price_history',
        'get_price_graph',
        'analyze_price',
        'compare_products',
        'compare_locales',
        'search_products',
        'search_categories',
        'category_lookup',
        'product_finder',
        'product_finder_fields',
        'get_deals',
        'get_lightning_deals',
        'get_best_sellers',
        'get_seller',
        'get_top_sellers',
        'seller_finder',
        'tracking_list',
        'get_token_status',
      ]),
    },
    ...contyHimetricaDinzoProviders,
  }

export const OFFICIAL_MCP_PROVIDER_IDS = Object.keys(
  OFFICIAL_MCP_PROVIDERS,
) as OfficialMcpProviderId[]

export function officialMcpProvider(id: string): OfficialMcpProvider | undefined {
  if (id === 'titanos' && config.mexericaOfficialMcp.titanosStudioRead) {
    const provider = OFFICIAL_MCP_PROVIDERS.titanos

    return {
      ...provider,
      scopes: [...provider.scopes, 'media:library:read', 'creative:projects:read'],
    }
  }

  return Object.hasOwn(OFFICIAL_MCP_PROVIDERS, id)
    ? OFFICIAL_MCP_PROVIDERS[id as OfficialMcpProviderId]
    : undefined
}

/** A provider with no classified tool cannot be offered: every call would be refused. */
export const isClassified = (provider: OfficialMcpProvider) => provider.readTools.size > 0
