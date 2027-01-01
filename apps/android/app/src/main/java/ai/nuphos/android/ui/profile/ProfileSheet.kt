// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.ui.profile

import ai.nuphos.android.BuildConfig
import ai.nuphos.android.NuphosApplication
import ai.nuphos.android.R
import ai.nuphos.android.data.OnboardingLanguage
import ai.nuphos.android.mexerica.settings.AppAppearance
import ai.nuphos.android.mexerica.settings.AppLanguage
import ai.nuphos.android.mexerica.settings.SearchLine
import ai.nuphos.android.mexerica.settings.MoreSettings
import ai.nuphos.android.mexerica.settings.SettingsModePicker
import ai.nuphos.android.mexerica.settings.SettingsPage
import ai.nuphos.android.mexerica.settings.settingsRows
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.theme.IosColor
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProfileSheet(user: NuphosUser, workspaceName: String? = null, onWorkspace: (() -> Unit)? = null, workspacePicker: (@Composable (onBack: () -> Unit) -> Unit)? = null, teamId: String? = null, showIntegrations: Boolean = false, membersPage: (@Composable (onClose: () -> Unit) -> Unit)? = null, onDismiss: () -> Unit) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val injectedVoice = ai.nuphos.android.voice.LocalVoiceServices.current
    val voiceServices = remember(context, injectedVoice) { injectedVoice ?: ai.nuphos.android.voice.deviceVoiceServices(context) }
    val auth = LocalAuthSession.current
    var computerNotifications by remember(auth.generation, teamId) { mutableStateOf(false) }
    var computerAccess by remember(auth.generation, teamId) { mutableStateOf(false) }
    val subscriptionToken = auth.token
    val canManageAccess = !teamId.isNullOrBlank() && subscriptionToken != null
    val canSubscribe = teamId != null && subscriptionToken != null && auth.aiAllowed &&
        ai.nuphos.android.data.BackendOrigin.supportsCloudPush()
    val pushPrefs = remember(context) {
        context.getSharedPreferences(ai.nuphos.android.mexerica.notifications.MexericaPushPreferences.FILE, android.content.Context.MODE_PRIVATE)
    }
    val notifyOnCompletionSupported = ai.nuphos.android.mexerica.notifications.MexericaPushPreferences
        .supportsNotifyOnCompletion(pushPrefs)
    val noticeSilence = ai.nuphos.android.mexerica.notifications.rememberNoticeSilence(subscriptionToken)
    var showingConnectors by remember(auth.generation) { mutableStateOf(false) }
    var choosingWorkspace by remember(auth.generation) { mutableStateOf(false) }
    var showingMembers by remember(auth.generation, teamId) { mutableStateOf(false) }
    var appIcon by remember(user.id) { mutableStateOf(false) }
    var edit by remember(user.id) { mutableStateOf(false) }
    var deletion by remember(user.id) { mutableStateOf(false) }
    var devices by remember(user.id) { mutableStateOf(false) }
    var deviceApps by remember(auth.generation, teamId) { mutableStateOf(false) }
    var aloneChanges by remember(auth.generation, teamId) { mutableStateOf(false) }
    val alone = ai.nuphos.android.mexerica.actalone.rememberAloneSettings(auth.token.takeIf { auth.aiAllowed }, teamId)
    val deviceAppsOffered = ai.nuphos.android.mexerica.deviceapps.rememberAccountDevicesOffered(auth.token, teamId)
    var outsideCheck by remember(auth.generation) { mutableStateOf(false) }
    val outsideCheckOffer = ai.nuphos.android.mexerica.outsidecheck.rememberOutsideCheckOffer(auth.token, auth.aiAllowed)
    var twoFactor by remember(user.id) { mutableStateOf(TwoFactorResume.take(context)) }
    var vault by remember(user.id) { mutableStateOf(false) }
    var withdraw by remember(user.id) { mutableStateOf(false) }
    var about by remember(user.id) { mutableStateOf(false) }
    var myPages by remember(auth.generation) { mutableStateOf(false) }
    val pagesOffered = ai.nuphos.android.mexerica.pages.rememberPagesOffered(auth.token)
    val uri = LocalUriHandler.current
    // Kept across the restart a new theme or language makes.
    var page by rememberSaveable(user.id) { mutableStateOf<SettingsPage?>(null) }
    // A page reached by searching shows everything it holds.
    var found by rememberSaveable(user.id) { mutableStateOf(false) }
    AccountSheet(onDismiss) { close ->
        val content: @Composable (SettingsPage?) -> Unit = { shown ->
            ProfileContent(
                page = shown,
                onPage = { page = it },
                whole = found,
                onFound = { found = it },
                canWithdraw = auth.aiAllowed,
                consentBusy = auth.consentBusy,
                consentError = auth.consentError,
                onDevices = { devices = true },
                onDeviceApps = if (deviceAppsOffered) ({ deviceApps = true }) else null,
                onOutsideCheck = if (outsideCheckOffer != null) ({ outsideCheck = true }) else null,
                onTwoFactor = { twoFactor = true },
                onVault = { vault = true },
                onPrivacy = { uri.openUri("https://www.mexerica.app/privacy") },
                onWithdraw = { withdraw = true },
                onDeletion = { deletion = true },
                onAppIcon = { appIcon = true },
                onAbout = { about = true },
                onMyPages = if (pagesOffered.pages) ({ myPages = true }) else null,
                alone = alone,
                onAloneChanges = { aloneChanges = true },
                accounts = { SavedAccountsList(auth, allowAdding = true, onSwitch = close, onEditProfile = { edit = true }) },
                voiceSettings = {
                    ai.nuphos.android.voice.VoiceSettingsField(voiceServices)
                    ai.nuphos.android.mexerica.voice.MexericaVoiceSettings()
                },
                onComputerNotifications = if (canSubscribe) ({ computerNotifications = true }) else null,
                onComputerAccess = if (canManageAccess) ({ computerAccess = true }) else null,
                noticeSilence = noticeSilence?.takeIf { it.offered }?.let { model ->
                    { ai.nuphos.android.mexerica.notifications.NoticeSilenceRows(model) }
                },
                notifyOnCompletion = if (notifyOnCompletionSupported) ({
                    ai.nuphos.android.mexerica.notifications.MexericaNotifyOnCompletionRow()
                }) else null,
                onConnectors = if (showIntegrations && auth.aiAllowed) ({ showingConnectors = true }) else null,
                privacySettings = null,
                appearanceSettings = { ai.nuphos.android.mexerica.clock.ClockFormatSetting() },
                moreAppearanceSettings = {
                    val app = context.applicationContext as NuphosApplication
                    val avatarsLabel = stringResource(R.string.account_bot_avatars)
                    Row(Modifier.fillMaxWidth().heightIn(min = RowMinHeight).padding(horizontal = 16.dp),
                        verticalAlignment = Alignment.CenterVertically) {
                        Text(avatarsLabel, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                        Switch(checked = app.botAvatarsEnabled, onCheckedChange = app::updateBotAvatars,
                            modifier = Modifier.testTag("account-bot-avatars").semantics {
                                contentDescription = avatarsLabel
                            })
                    }
                    ai.nuphos.android.mexerica.codedetect.DetectCodeSetting()
                },
                conversationSettings = {
                    ai.nuphos.android.mexerica.reactions.BotReactionsSetting()
                    ai.nuphos.android.mexerica.nextprompt.NextPromptSetting()
                    ai.nuphos.android.mexerica.nextprompt.ReplySuggestionsSetting(teamId, workspaceName)
                },
                sendKeySettings = { ai.nuphos.android.mexerica.compose.ComposerSendKeySetting() },
                swipeSettings = { ai.nuphos.android.mexerica.ConversationSwipeSettingsSection() },
                legalSettings = if (auth.legalConsentStatus != null) ({
                    ai.nuphos.android.mexerica.legal.LegalConsentAccountSection()
                }) else null,
                workspaceSettings = if (onWorkspace != null || workspacePicker != null || membersPage != null) ({
                    if (onWorkspace != null || workspacePicker != null) {
                        ProfileAction(stringResource(R.string.profile_workspace), subtitle = workspaceName, disclosure = true,
                            onClick = { if (workspacePicker != null) choosingWorkspace = true else onWorkspace?.invoke() })
                    }
                    if (membersPage != null) {
                        if (onWorkspace != null || workspacePicker != null) ProfileDivider(Modifier.testTag("profile-account-line-members"))
                        ProfileAction(stringResource(R.string.members_entry), disclosure = true, onClick = { showingMembers = true })
                    }
                }) else null,
            )
        }
        PushedPage(stringResource(R.string.mexerica_home_settings), close, root = true, titleTag = "account-sheet-title", backTag = "account-sheet-close") { content(null) }
        page?.let { shown ->
            PushedPage(stringResource(shown.title), { page = null }, titleTag = "settings-page-title") { content(shown) }
        }
        if (showingConnectors && showIntegrations && auth.aiAllowed) {
            val connectors = ai.nuphos.android.ui.connectors.rememberConnectorsNavigation()
            // Its connected list and accounts push over this whole page, header included, within the sheet.
            val title = stringResource(R.string.account_connectors)
            ai.nuphos.android.ui.connectors.ConnectorsPage(connectors) { catalog ->
                PushedPage(title, { showingConnectors = false }, titleTag = "account-connectors-title",
                    actions = { ai.nuphos.android.ui.connectors.ConnectedEntry(connectors) }) { catalog() }
            }
        }
        if (choosingWorkspace && workspacePicker != null) {
            PushedPage(stringResource(R.string.profile_workspace), { choosingWorkspace = false }) {
                workspacePicker { choosingWorkspace = false }
            }
        }
        if (showingMembers && membersPage != null) {
            PushedPage(stringResource(R.string.members_title), { showingMembers = false }, titleTag = "members-title") {
                // Leaving the team closes the whole sheet, animating it down like the X.
                membersPage { showingMembers = false; close() }
            }
        }
        if (computerNotifications && canSubscribe) {
            ComputerNotificationsSheet(subscriptionToken, teamId) { computerNotifications = false }
        }
        if (computerAccess && teamId != null && subscriptionToken != null) {
            ComputerAccessSheet(subscriptionToken, teamId) { computerAccess = false }
        }
        if (edit) EditProfileSheet(user = auth.user ?: user, onDismiss = { edit = false })
        if (devices) SignedInDevicesSheet(onDismiss = { devices = false })
        if (deviceApps && teamId != null && subscriptionToken != null) {
            ai.nuphos.android.mexerica.deviceapps.AccountDevicesPage(subscriptionToken, teamId) { deviceApps = false }
        }
        if (outsideCheck && outsideCheckOffer != null && subscriptionToken != null) {
            ai.nuphos.android.mexerica.outsidecheck.OutsideCheckPage(subscriptionToken, outsideCheckOffer) { outsideCheck = false }
        }
        if (aloneChanges && teamId != null && subscriptionToken != null) {
            ai.nuphos.android.mexerica.actalone.AloneChangesPage(subscriptionToken, teamId) { aloneChanges = false }
        }
        if (twoFactor) ai.nuphos.android.mexerica.AuthenticationPage((auth.user ?: user).email, onDismiss = { twoFactor = false })
        if (vault) ai.nuphos.android.ui.vault.VaultPage(onDismiss = { vault = false })
        if (deletion) AccountDeletionSheet(onDismiss = { deletion = false })
        if (appIcon) AppIconSheet(onDismiss = { appIcon = false })
        if (about) ai.nuphos.android.mexerica.about.MexericaAboutPage(onDismiss = { about = false })
        if (myPages && subscriptionToken != null) {
            val api = remember(subscriptionToken) { ai.nuphos.android.mexerica.pages.PagesApi(subscriptionToken) }
            ai.nuphos.android.mexerica.pages.MyPages(api, pagesOffered.pagesPublish) { myPages = false }
        }
        if (withdraw) {
            AlertDialog(
                onDismissRequest = { withdraw = false },
                title = { Text(stringResource(R.string.profile_withdraw_title)) },
                text = { Text(stringResource(R.string.profile_withdraw_body)) },
                confirmButton = { TextButton(enabled = !auth.consentBusy, onClick = { withdraw = false; auth.setAIConsent(false) }) { Text(stringResource(R.string.profile_withdraw_confirm)) } },
                dismissButton = { TextButton(onClick = { withdraw = false }) { Text(stringResource(R.string.cancel)) } },
            )
        }
    }
}

// Measured from the iOS Account page (List, insetGrouped); iOS points are used as dp.
private val RowMinHeight = 51.5.dp
private val CardShape = RoundedCornerShape(26.dp)

/**
 * Settings: with no [page], the accounts signed in here, then one row for each subject and a search that finds a
 * page by what it holds; with one, that page's settings. A row is there only when what it opens is.
 */
@Composable
internal fun ProfileContent(
    canWithdraw: Boolean,
    consentBusy: Boolean,
    consentError: String?,
    onDevices: () -> Unit,
    onTwoFactor: () -> Unit,
    onVault: (() -> Unit)? = null,
    onPrivacy: () -> Unit,
    onWithdraw: () -> Unit,
    onDeletion: () -> Unit,
    onAppIcon: () -> Unit = {},
    privacySettings: (@Composable () -> Unit)? = null,
    voiceSettings: @Composable () -> Unit,
    workspaceSettings: (@Composable () -> Unit)? = null,
    onComputerNotifications: (() -> Unit)? = null,
    onComputerAccess: (() -> Unit)? = null,
    noticeSilence: (@Composable () -> Unit)? = null,
    notifyOnCompletion: (@Composable () -> Unit)? = null,
    accounts: (@Composable () -> Unit)? = null,
    appearanceSettings: (@Composable () -> Unit)? = null,
    moreAppearanceSettings: (@Composable () -> Unit)? = null,
    conversationSettings: (@Composable () -> Unit)? = null,
    sendKeySettings: (@Composable () -> Unit)? = null,
    swipeSettings: (@Composable () -> Unit)? = null,
    legalSettings: (@Composable () -> Unit)? = null,
    onConnectors: (() -> Unit)? = null,
    onAbout: (() -> Unit)? = null,
    onMyPages: (() -> Unit)? = null,
    onDeviceApps: (() -> Unit)? = null,
    onOutsideCheck: (() -> Unit)? = null,
    alone: ai.nuphos.android.mexerica.actalone.AloneSettingsModel? = null,
    onAloneChanges: () -> Unit = {},
    page: SettingsPage? = null,
    onPage: (SettingsPage) -> Unit = {},
    whole: Boolean = true,
    onFound: (Boolean) -> Unit = {},
) {
    val approval = ai.nuphos.android.mexerica.approvaldefault.ApprovalDefaultHub.current?.takeIf { LocalAuthSession.current.aiAllowed }
    Column(
        Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(start = 16.dp, end = 16.dp, bottom = 16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Column(
            Modifier.widthIn(max = 600.dp).fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(17.dp),
        ) {
            when (page) {
                null -> {
                    val offered = buildMap<SettingsPage, List<Int>> {
                        put(SettingsPage.Appearance, listOf(R.string.mexerica_look_theme, R.string.mexerica_look_language, R.string.account_bot_avatars,
                            R.string.profile_group_app_icon, R.string.mexerica_clock_format))
                        val notices = listOfNotNull(R.string.mexerica_silence_title.takeIf { noticeSilence != null },
                            R.string.mexerica_notify_on_completion.takeIf { notifyOnCompletion != null },
                            R.string.account_computer_alerts.takeIf { onComputerNotifications != null })
                        if (notices.isNotEmpty()) put(SettingsPage.Notifications, notices)
                        put(SettingsPage.Voice, listOf(R.string.shell_voice_input, R.string.shell_voice_prompt))
                        val talk = listOfNotNull(R.string.composer_suggested_next.takeIf { conversationSettings != null },
                            R.string.mexerica_swipe_actions.takeIf { swipeSettings != null },
                            R.string.mexerica_action_approval.takeIf { approval != null }, R.string.mexerica_alone_changes.takeIf { alone?.offered == true })
                        if (talk.isNotEmpty()) put(SettingsPage.Conversation, talk)
                        if (onConnectors != null) put(SettingsPage.Connectors, emptyList())
                        if (onVault != null) put(SettingsPage.Vault, emptyList())
                        if (onMyPages != null) put(SettingsPage.Pages, emptyList())
                        val computers = listOfNotNull(R.string.account_computer_access.takeIf { onComputerAccess != null },
                            R.string.mexerica_device_apps_title.takeIf { onDeviceApps != null })
                        if (computers.isNotEmpty()) put(SettingsPage.Computers, computers)
                        if (workspaceSettings != null) put(SettingsPage.Team, listOf(R.string.members_entry))
                        put(SettingsPage.Security, listOfNotNull(R.string.profile_devices_title, R.string.mexerica_auth_title,
                            R.string.profile_privacy_policy, R.string.mexerica_outside_check_title.takeIf { onOutsideCheck != null }))
                        if (onAbout != null) put(SettingsPage.About, emptyList())
                        put(SettingsPage.Deletion, emptyList())
                    }
                    SettingsList(offered, accounts) { opened, searched ->
                        onFound(searched)
                        when (opened) {
                            SettingsPage.Connectors -> onConnectors?.invoke()
                            SettingsPage.Vault -> onVault?.invoke()
                            SettingsPage.Pages -> onMyPages?.invoke()
                            SettingsPage.About -> onAbout?.invoke()
                            SettingsPage.Deletion -> onDeletion()
                            else -> onPage(opened)
                        }
                    }
                }
                SettingsPage.Appearance -> {
                    ProfileGroup(stringResource(R.string.mexerica_look_theme)) { ThemeRows() }
                    ProfileGroup { LanguageRow() }
                    ProfileGroup {
                        if (appearanceSettings != null) {
                            appearanceSettings()
                            ProfileDivider()
                        }
                        ProfileAction(stringResource(R.string.profile_group_app_icon), disclosure = true, onClick = onAppIcon)
                    }
                    if (moreAppearanceSettings != null) MoreSettings(whole) {
                        ProfileGroup(footer = stringResource(R.string.account_bot_avatars_help)) { moreAppearanceSettings() }
                    }
                }
                SettingsPage.Notifications -> {
                    if (noticeSilence != null) ProfileGroup(
                        stringResource(R.string.mexerica_silence_title),
                        footer = stringResource(R.string.mexerica_silence_help),
                    ) { noticeSilence() }
                    if (notifyOnCompletion != null) ProfileGroup(footer = stringResource(R.string.mexerica_notify_on_completion_help)) { notifyOnCompletion() }
                    if (onComputerNotifications != null) ProfileGroup(footer = stringResource(R.string.computer_notifications_help)) {
                        ProfileAction(stringResource(R.string.account_computer_alerts), disclosure = true, onClick = onComputerNotifications)
                    }
                }
                SettingsPage.Voice -> ProfileGroup(
                    stringResource(R.string.shell_voice_input),
                    footer = "${stringResource(R.string.shell_voice_subscription)} ${stringResource(R.string.shell_voice_prompt_help)}",
                ) {
                    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) { voiceSettings() }
                }
                SettingsPage.Conversation -> {
                    if (conversationSettings != null) ProfileGroup { conversationSettings() }
                    approval?.let { model ->
                        ProfileGroup(stringResource(R.string.mexerica_action_approval), footer = stringResource(R.string.mexerica_action_approval_help)) {
                            ai.nuphos.android.mexerica.approvaldefault.ActionApprovalSetting(model)
                        }
                    }
                    if (swipeSettings != null || sendKeySettings != null || alone?.offered == true) MoreSettings(whole) {
                        if (swipeSettings != null) ProfileGroup(
                            stringResource(R.string.mexerica_swipe_actions),
                            footer = stringResource(R.string.mexerica_swipe_full_help),
                        ) { swipeSettings() }
                        if (sendKeySettings != null) ProfileGroup { sendKeySettings() }
                        if (alone?.offered == true) ProfileGroup(footer = ai.nuphos.android.mexerica.actalone.aloneSettingsHelp(alone)) {
                            ai.nuphos.android.mexerica.actalone.AloneSettingsRows(alone)
                            ProfileDivider()
                            ProfileAction(stringResource(R.string.mexerica_alone_changes), disclosure = true, onClick = onAloneChanges)
                        }
                    }
                }
                SettingsPage.Computers -> ProfileGroup {
                    if (onComputerAccess != null) ProfileAction(stringResource(R.string.account_computer_access), disclosure = true, onClick = onComputerAccess)
                    if (onDeviceApps != null) {
                        if (onComputerAccess != null) ProfileDivider(Modifier.testTag("profile-account-line-device-apps"))
                        ProfileAction(stringResource(R.string.mexerica_device_apps_title), disclosure = true, onClick = onDeviceApps)
                    }
                }
                SettingsPage.Team -> ProfileGroup { workspaceSettings?.invoke() }
                SettingsPage.Security -> {
                    ProfileGroup {
                        ProfileAction(stringResource(R.string.profile_devices_title), disclosure = true, onClick = onDevices)
                        ProfileDivider(Modifier.testTag("profile-account-line-devices"))
                        ProfileAction(stringResource(R.string.mexerica_auth_title), disclosure = true, onClick = onTwoFactor)
                    }
                    if (legalSettings != null) ProfileGroup(stringResource(R.string.mexerica_legal_section_title)) { legalSettings() }
                    ProfileGroup(footer = if (privacySettings != null) stringResource(R.string.profile_usage_data_help) else null) {
                        if (privacySettings != null) {
                            privacySettings()
                            ProfileDivider()
                        }
                        ProfileAction(stringResource(R.string.profile_privacy_policy), onClick = onPrivacy)
                        ProfileDivider()
                        if (canWithdraw) {
                            ProfileAction(stringResource(R.string.profile_withdraw_action), enabled = !consentBusy, onClick = onWithdraw)
                        } else {
                            Text(stringResource(R.string.profile_ai_sharing_off), style = MaterialTheme.typography.bodyLarge,
                                modifier = Modifier.fillMaxWidth().heightIn(min = RowMinHeight).padding(horizontal = 16.dp, vertical = 14.dp))
                        }
                        consentError?.let {
                            Text(it, modifier = Modifier.padding(16.dp), color = MaterialTheme.colorScheme.error)
                        }
                    }
                    if (onOutsideCheck != null) MoreSettings(whole) {
                        ProfileGroup { ProfileAction(stringResource(R.string.mexerica_outside_check_title), disclosure = true, onClick = onOutsideCheck) }
                    }
                }
                // Each opens a whole page of its own from the list.
                SettingsPage.Connectors, SettingsPage.Vault, SettingsPage.Pages, SettingsPage.About, SettingsPage.Deletion -> Unit
            }
        }
    }
}

/** The list: search, the accounts, a card for each group of subjects, the mode and the app's version. */
@Composable
private fun SettingsList(offered: Map<SettingsPage, List<Int>>, accounts: (@Composable () -> Unit)?, open: (SettingsPage, searched: Boolean) -> Unit) {
    var query by rememberSaveable { mutableStateOf("") }
    val searching = query.isNotBlank()
    SettingsSearch(query) { query = it }
    if (accounts != null && !searching) ProfileGroup(stringResource(R.string.account_signed_in_accounts)) { accounts() }
    val groups = settingsRows(offered).map { group -> group.title to group.rows.filter { it.found(query) } }.filter { it.second.isNotEmpty() }
    groups.forEach { (title, rows) ->
        ProfileGroup(title?.let { stringResource(it) }) {
            rows.forEachIndexed { index, row ->
                if (index > 0) ProfileDivider(Modifier.padding(start = 40.dp))
                ProfileAction(row.title, destructive = row.page == SettingsPage.Deletion, disclosure = true,
                    subtitle = row.holds.joinToString(", "), subtitleLines = 1, icon = row.page.icon, tag = row.page.tag) { open(row.page, searching) }
            }
        }
    }
    if (groups.isEmpty()) Text(stringResource(R.string.mexerica_home_nothing), Modifier.fillMaxWidth().padding(16.dp).testTag("settings-nothing"),
        style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
    if (!searching) SettingsModePicker()
    Column(
        Modifier.fillMaxWidth().padding(20.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Image(painterResource(R.drawable.nuphos_icon), contentDescription = null, modifier = Modifier.size(36.dp))
        Text("Mexerica", style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text("${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})",
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.testTag("account-version"))
    }
}

@Composable
private fun SettingsSearch(value: String, onChange: (String) -> Unit) {
    SearchLine(value, onChange, stringResource(R.string.mexerica_look_search_settings), Modifier.padding(top = 8.dp).testTag("settings-search"))
}

@Composable
private fun ThemeRows() {
    val context = LocalContext.current
    var chosen by remember { mutableStateOf(AppAppearance.current(context)) }
    Column(Modifier.selectableGroup()) {
        AppAppearance.entries.forEachIndexed { index, option ->
            if (index > 0) ProfileDivider()
            Row(Modifier.fillMaxWidth().heightIn(min = RowMinHeight)
                .selectable(chosen == option, role = Role.RadioButton) { chosen = option; option.choose(context) }
                .padding(horizontal = 16.dp).testTag("settings-theme-${option.stored}"), verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(option.title), Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
                if (chosen == option) Icon(painterResource(R.drawable.team_lucide_check), null, Modifier.size(18.dp), tint = IosColor.link)
            }
        }
    }
}

@Composable
private fun LanguageRow() {
    val context = LocalContext.current
    val current = OnboardingLanguage.code(LocalConfiguration.current.locales[0])
    val auth = LocalAuthSession.current
    var open by remember { mutableStateOf(false) }
    Box {
        ProfileAction(stringResource(R.string.mexerica_look_language), subtitle = AppLanguage.options.first { it.first == current }.second,
            disclosure = true, tag = "settings-language") { open = true }
        DropdownMenu(open, onDismissRequest = { open = false }) {
            AppLanguage.options.forEach { (code, name, tag) ->
                DropdownMenuItem(text = { Text(name) }, trailingIcon = { if (code == current) Icon(painterResource(R.drawable.team_lucide_check), null, Modifier.size(18.dp)) },
                    onClick = { open = false; auth.saveLanguage(code); AppLanguage.choose(context, tag) })
            }
        }
    }
    if (auth.languageSyncFailed) {
        TextButton(onClick = { auth.saveLanguage(current) }) {
            Text(stringResource(R.string.mex_team_local_language) + " · " + stringResource(R.string.chats_members_retry))
        }
    }
}

@Composable
private fun ProfileGroup(title: String? = null, footer: String? = null, content: @Composable ColumnScope.() -> Unit) {
    Column {
        if (title != null) Text(
            title,
            // SwiftUI inset-grouped section headers have a 40pt cell at the default text size.
            modifier = Modifier.testTag("profile-header-$title").fillMaxWidth().heightIn(min = 40.dp).wrapContentHeight()
                .padding(horizontal = 16.dp, vertical = 6.dp),
            style = MaterialTheme.typography.bodyLarge.copy(fontSize = 17.sp),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Surface(
            modifier = Modifier.then(if (title != null) Modifier.testTag("profile-group-$title") else Modifier),
            shape = CardShape,
            color = MaterialTheme.colorScheme.surface,
        ) {
            Column(Modifier.fillMaxWidth(), content = content)
        }
        if (footer != null) Text(
            footer,
            modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun ProfileAction(
    label: String,
    enabled: Boolean = true,
    destructive: Boolean = false,
    disclosure: Boolean = false,
    subtitle: String? = null,
    subtitleLines: Int = 2,
    icon: Int? = null,
    tag: String? = null,
    onClick: () -> Unit,
) {
    TextButton(
        onClick = onClick,
        enabled = enabled,
        modifier = Modifier.fillMaxWidth().heightIn(min = RowMinHeight).then(if (tag != null) Modifier.testTag(tag) else Modifier),
        shape = RoundedCornerShape(0.dp),
        colors = androidx.compose.material3.ButtonDefaults.textButtonColors(
            contentColor = if (destructive) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            if (icon != null) Icon(
                painterResource(icon),
                contentDescription = null,
                modifier = Modifier.padding(end = 18.dp).size(18.dp),
            )
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(label, style = MaterialTheme.typography.bodyLarge)
                subtitle?.takeIf { it.isNotEmpty() }?.let {
                    Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = subtitleLines, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                }
            }
            if (disclosure) Icon(
                painterResource(R.drawable.chats_lucide_chevron_right),
                contentDescription = null,
                modifier = Modifier.padding(start = 8.dp).size(18.dp)
                    .scale(scaleX = if (LocalLayoutDirection.current == LayoutDirection.Rtl) -1f else 1f, scaleY = 1f)
                    .testTag("profile-disclosure-$label"),
                tint = MaterialTheme.colorScheme.outline,
            )
        }
    }
}

/** Internal rows share their text inset; the group itself has no top/bottom rule. */
@Composable
private fun ProfileDivider(modifier: Modifier = Modifier) {
    HorizontalDivider(modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp).then(modifier),
        thickness = 0.5.dp, color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f))
}
