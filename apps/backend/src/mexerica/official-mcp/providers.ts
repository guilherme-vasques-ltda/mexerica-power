import titanosReadTools from './titanos-read-tools.json'

/**
 * The official remote MCP servers a person can sign in to with their own account (MEP-1032).
 * Every address and endpoint is fixed here: discovery at sign-in only confirms the provider still
 * publishes exactly these, and nothing a client sends can point the flow anywhere else.
 */
export type OfficialMcpProviderId =
  | 'titanos'
  | 'otto'
  | 'visor'
  | 'higgsfield'
  | 'helium10'
  | 'junglescout'
  | 'conty'
  | 'himetrica'
  | 'dinzo'

export type OfficialMcpProvider = {
  id: OfficialMcpProviderId
  name: string
  /** The MCP endpoint (RFC 8707 resource); the only address the proxy dials for this provider. */
  resource: string
  /** Where the provider publishes its RFC 9728 protected resource metadata. */
  protectedResourceMetadata: string
  /** Where the provider publishes its RFC 8414 authorization server metadata. */
  authorizationServerMetadata: string
  issuer: string
  authorize: string
  token: string
  register: string
  revoke: string | null
  /** The provider sends `iss` on the authorization response (RFC 9207), so it is required. */
  issInResponse: boolean
  /** What is asked for at sign-in: read access only. */
  scopes: readonly string[]
  /**
   * The provider offers only one broad permission, so its read limit is ours alone: the person
   * accepts that before signing in, and every call stays inside `readTools`.
   */
  broadOnly: boolean
  /**
   * Tools classified as reading data, from the provider's own documentation or contract. Anything
   * else is refused until it is classified here; remote annotations are never trusted for this.
   */
  readTools: ReadonlySet<string>
  /** A meta-tool that runs another tool by name: allowed only for a read tool named in `name`. */
  dispatchTool?: { name: string; argument: string; local: ReadonlySet<string> }
}

const TITANOS_ORIGIN = 'https://www.titanos.com.br'
const HELIUM10_ISSUER = 'https://h10api.pacvue.com/authhub/api/scenarios/mcp'
const HELIUM10_AUTH = 'https://members.helium10.com/authhub/api/scenarios/mcp'
const CONTY_ORIGIN = 'https://mcp.appconty.com'
const HIMETRICA_ORIGIN = 'https://app.himetrica.com'
const DINZO_ORIGIN = 'https://api.dinzo.com.br'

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
    conty: {
      id: 'conty',
      name: 'Conty',
      resource: `${CONTY_ORIGIN}/mcp`,
      protectedResourceMetadata: `${CONTY_ORIGIN}/.well-known/oauth-protected-resource/mcp`,
      authorizationServerMetadata: `${CONTY_ORIGIN}/.well-known/oauth-authorization-server`,
      issuer: CONTY_ORIGIN,
      authorize: `${CONTY_ORIGIN}/authorize`,
      token: `${CONTY_ORIGIN}/token`,
      register: `${CONTY_ORIGIN}/register`,
      revoke: `${CONTY_ORIGIN}/token`,
      issInResponse: false,
      scopes: ['campaigns:read'],
      broadOnly: false,
      readTools: new Set([
        'listar_campanhas',
        'detalhar_campanha',
        'contagens_campanha',
        'buscar_creators',
        'ver_perfil_creator',
        'listar_missoes',
        'detalhar_comunidade',
        'analytics_comunidade',
      ]),
    },
    himetrica: {
      id: 'himetrica',
      name: 'Himetrica',
      resource: `${HIMETRICA_ORIGIN}/api/v1/mcp`,
      protectedResourceMetadata: `${HIMETRICA_ORIGIN}/.well-known/oauth-protected-resource/api/v1/mcp`,
      authorizationServerMetadata: `${HIMETRICA_ORIGIN}/.well-known/oauth-authorization-server`,
      issuer: HIMETRICA_ORIGIN,
      authorize: `${HIMETRICA_ORIGIN}/oauth/authorize`,
      token: `${HIMETRICA_ORIGIN}/oauth/token`,
      register: `${HIMETRICA_ORIGIN}/oauth/register`,
      revoke: `${HIMETRICA_ORIGIN}/oauth/revoke`,
      issInResponse: false,
      scopes: ['mcp'],
      broadOnly: true,
      readTools: new Set([
        'list_projects',
        'get_project_summary',
        'get_analytics',
        'get_timeseries',
        'get_realtime',
        'get_top_pages',
        'get_traffic_sources',
        'get_top_locations',
        'get_events',
        'get_revenue',
        'get_revenue_timeseries',
        'get_channel_roi',
        'list_funnels',
        'get_funnel',
      ]),
    },
    dinzo: {
      id: 'dinzo',
      name: 'Dinzo',
      resource: `${DINZO_ORIGIN}/mcp`,
      protectedResourceMetadata: `${DINZO_ORIGIN}/.well-known/oauth-protected-resource/mcp`,
      authorizationServerMetadata: `${DINZO_ORIGIN}/.well-known/oauth-authorization-server`,
      issuer: DINZO_ORIGIN,
      authorize: `${DINZO_ORIGIN}/oauth/authorize`,
      token: `${DINZO_ORIGIN}/oauth/token`,
      register: `${DINZO_ORIGIN}/oauth/register`,
      revoke: null,
      issInResponse: true,
      scopes: ['dinzo:read'],
      broadOnly: false,
      readTools: new Set([
        'saldo_previsto',
        'simular_compra',
        'listar_faturas',
        'encontrar_duplicados',
        'saldo_diario_conta',
        'relatorio',
        'listar_parcelamentos',
      ]),
    },
  }

export const OFFICIAL_MCP_PROVIDER_IDS = Object.keys(
  OFFICIAL_MCP_PROVIDERS,
) as OfficialMcpProviderId[]

export function officialMcpProvider(id: string): OfficialMcpProvider | undefined {
  return Object.hasOwn(OFFICIAL_MCP_PROVIDERS, id)
    ? OFFICIAL_MCP_PROVIDERS[id as OfficialMcpProviderId]
    : undefined
}

/** A provider with no classified tool cannot be offered: every call would be refused. */
export const isClassified = (provider: OfficialMcpProvider) => provider.readTools.size > 0
