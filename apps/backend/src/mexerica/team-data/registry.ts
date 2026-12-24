/* eslint-disable max-lines -- the registry lists one entry per Mexerica collection */
// Mexerica collections: team ZIP import/export and team or account deletion (MEP-183).
// Every collection Mexerica creates is listed here; registry.test.ts fails on one that is not.
import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { users } from '@/lib/identity/shared'

import { eraseFallbackSettings } from '../ai-fallback/store'
import { AUTO_COMPACTION_COLLECTION, eraseAutoCompaction } from '../auto-compaction/settings'
import { PLUGINS_BRAND_NAME } from '../brand'
import {
  deleteAllComposioConnections,
  deleteTeamComposioConnections,
} from '../composio-connection-flow'
import { composioConnections } from '../composio-connections'
import { eraseGoogleRevocations } from '../google-direct-revocations'
import { eraseResponseStyle, RESPONSE_STYLE_COLLECTION } from '../response-style/store'

import { ADMIN_DATA } from './admin-data'
import { APPROVAL_DATA } from './approval-data'
import { BOT_DELETION_TEAM_DATA } from './bot-deletion-data'
import { BOT_DISPATCH_TEAM_DATA } from './bot-dispatch-data'
import { BOT_PACKS_TEAM_DATA } from './bot-packs-data'
import { BOX_ACCOUNTS_TEAM_DATA } from './box-accounts-data'
import { CALENDAR_TEAM_DATA } from './calendly-data'
import { CHAT_PREVIEW_TEAM_DATA } from './chat-preview-data'
import { CHAT_RECEIPT_TEAM_DATA } from './chat-receipt-data'
import { CLOUD_MACHINES_TEAM_DATA } from './cloud-machines-data'
import { CODING_PLUGIN_DATA } from './coding-plugin-data'
import { COMPOSIO_SERVER_DATA } from './composio-server-data'
import { MODEL_CATALOG_DATA } from './model-catalog-data'
import { COMPUTER_ACCESS_TEAM_DATA } from './computer-access-data'
import { CONNECTION_NAMES_TEAM_DATA } from './connection-names-data'
import { CONVERSATION_FILE_MOVES_TEAM_DATA } from './conversation-file-moves-data'
import { DEVICE_APPS_TEAM_DATA } from './device-apps-data'
import { EXTERNAL_MCP_TEAM_DATA } from './external-mcp-data'
import { FEATURE_TEAM_DATA } from './feature-data'
import { GITHUB_ACCOUNT_RULES_TEAM_DATA } from './github-account-rules-data'
import { GOOGLE_LINK_TEAM_DATA } from './google-link-data'
import { IMAGES_TEAM_DATA } from './images-data'
import { LINEAR_TEAM_DATA } from './linear-data'
import { CONNECTOR_USAGE_TEAM_DATA } from './connector-usage-data'
