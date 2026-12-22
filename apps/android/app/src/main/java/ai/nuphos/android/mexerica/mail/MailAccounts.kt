package ai.nuphos.android.mexerica.mail

import ai.nuphos.android.R
import ai.nuphos.android.ui.profile.PushedPage
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

private const val GMAIL = "gmail"
private const val OTHER = "other"

@Composable
private fun Form(content: @Composable ColumnScope.() -> Unit) = Column(
    Modifier.fillMaxSize().verticalScroll(rememberScrollState()).imePadding().navigationBarsPadding().padding(16.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp),
    content = content,
)

@Composable
private fun problem(title: Int, failure: MailFailure) = stringResource(title) + ". " + stringResource(mailErrorText(failure.code))

/** Connecting an account. The password is only ever in this field and in the one request that carries it. */
@Composable
internal fun MailConnectPage(store: MailStore, first: Boolean, openConnectors: () -> Unit, onConnected: (MailAccount) -> Unit, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    val gmailOffered = store.state?.mail?.providers?.contains(GMAIL) == true
    var provider by remember { mutableStateOf(if (gmailOffered) GMAIL else MAIL_PRESETS.first().id) }
    var address by remember { mutableStateOf("") }
    var name by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var username by remember { mutableStateOf("") }
    var imap by remember { mutableStateOf("" to 993) }
    var smtp by remember { mutableStateOf("" to 465) }
    var busy by remember { mutableStateOf(false) }
    var missing by remember { mutableStateOf<Int?>(null) }
    var failed by remember { mutableStateOf<MailFailure?>(null) }
    val gmail = provider == GMAIL
    val preset = MAIL_PRESETS.firstOrNull { it.id == provider }

    fun connect() {
        val email = address.trim()
        val servers = preset?.let { it.imap to it.smtp } ?: (
            MailEndpoint(imap.first.trim().lowercase(), imap.second, if (imap.second == 143) "starttls" else "tls") to
                MailEndpoint(smtp.first.trim().lowercase(), smtp.second, if (smtp.second == 587) "starttls" else "tls"))
        failed = null
        missing = when {
            gmail -> null
            !MailRules.isAddress(email) -> R.string.mexerica_mail_enter_address
            password.isEmpty() -> R.string.mexerica_mail_enter_password
            !MailRules.isHost(servers.first.host) || !MailRules.isHost(servers.second.host) -> R.string.mexerica_mail_enter_servers
            else -> null
        }
        if (missing != null) return
        busy = true
        scope.launch {
            try {
                onConnected(if (gmail) store.api.connectGmail(email, name.trim()) else store.api.connect(MailConnect(
                    email, name.trim(), username.trim().takeIf { preset == null && it.isNotEmpty() }, password, servers.first, servers.second)))
            } catch (e: MailFailure) { failed = e } finally {
                password = ""
                busy = false
            }
        }
    }

    PushedPage(stringResource(if (first) R.string.mexerica_mail_connect_title else R.string.mexerica_mail_add_account), { if (!busy) onBack() }, titleTag = "mail-connect-title") {
        Form {
            Text(stringResource(R.string.mexerica_mail_connect_intro), color = MaterialTheme.colorScheme.onSurfaceVariant)
            val other = stringResource(R.string.mexerica_mail_other_provider)
            Choice(R.string.mexerica_mail_provider, provider,
                (if (gmailOffered) listOf(GMAIL to "Gmail") else emptyList()) + MAIL_PRESETS.map { it.id to it.label } + (OTHER to other), !busy, "mail-provider") {
                provider = it
                address = ""
            }
            if (gmail) GmailChoice(store.api, address, !busy, openConnectors) { address = it }
            else Field(R.string.mexerica_mail_address, address, !busy, "mail-address", KeyboardType.Email, 254) { address = it }
            Field(R.string.mexerica_mail_display_name, name, !busy, "mail-name", KeyboardType.Text, 80) { name = it }
            if (!gmail) {
                PasswordField(R.string.mexerica_mail_app_password, password, !busy) { password = it }
                Text(stringResource(R.string.mexerica_mail_app_password_help), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (provider == OTHER) {
                Server(R.string.mexerica_mail_incoming, imap, listOf(993 to "993 · TLS", 143 to "143 · STARTTLS"), !busy, "mail-imap") { imap = it }
                Server(R.string.mexerica_mail_outgoing, smtp, listOf(465 to "465 · TLS", 587 to "587 · STARTTLS"), !busy, "mail-smtp") { smtp = it }
                Field(R.string.mexerica_mail_username, username, !busy, "mail-username", KeyboardType.Email, 254) { username = it }
            }
            missing?.let { MailNote(stringResource(it), attention = true) }
            failed?.let { MailNote(problem(R.string.mexerica_mail_connect_failed, it), attention = true) }
            Button(onClick = ::connect, enabled = !busy && (!gmail || address.isNotEmpty()), modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("mail-connect")) {
                Text(stringResource(if (busy) R.string.mexerica_mail_connecting else R.string.mexerica_mail_connect_account))
            }
            if (first) TurnOff(store)
        }
    }
}

@Composable
private fun GmailChoice(api: MailApi, value: String, enabled: Boolean, openConnectors: () -> Unit, onChange: (String) -> Unit) {
    var addresses by remember { mutableStateOf<List<String>?>(null) }
    var failed by remember { mutableStateOf<MailFailure?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    LaunchedEffect(attempt) {
        failed = null
        try { addresses = api.gmailChoices().also { if (value !in it) onChange(it.firstOrNull().orEmpty()) } } catch (e: MailFailure) { failed = e }
    }
    val known = addresses
    when {
        failed != null -> MailNote(stringResource(mailErrorText(failed?.code)), attention = true, action = stringResource(R.string.try_again)) { attempt++ }
        known == null -> Text(stringResource(R.string.mexerica_mail_loading), color = MaterialTheme.colorScheme.onSurfaceVariant)
        known.isEmpty() -> MailNote(stringResource(R.string.mexerica_mail_gmail_first), action = stringResource(R.string.mexerica_mail_open_connectors), onAction = openConnectors)
        else -> {
            Choice(R.string.mexerica_mail_address, value, known.map { it to it }, enabled, "mail-gmail", onChange)
            Text(stringResource(R.string.mexerica_mail_gmail_note), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

/** The connected accounts. The name others see and the color are changed on Desktop. */
@Composable
internal fun MailAccountsPage(store: MailStore, box: MailboxState, openConnectors: () -> Unit, onAdd: () -> Unit, onBack: () -> Unit) {
    val accounts = box.accounts.orEmpty()
    PushedPage(stringResource(R.string.mexerica_mail_accounts), onBack, titleTag = "mail-accounts-title", actions = if (accounts.size >= MailLimits.ACCOUNTS) null else ({
        IconButton(onClick = onAdd, Modifier.testTag("mail-add-account")) { Icon(Icons.Outlined.Add, stringResource(R.string.mexerica_mail_add_account)) }
    })) {
        Form {
            accounts.forEach { account -> androidx.compose.runtime.key(account.id) { AccountCard(store.api, box, account, openConnectors) } }
            TurnOff(store)
        }
    }
}

@Composable
private fun AccountCard(api: MailApi, box: MailboxState, account: MailAccount, openConnectors: () -> Unit) {
    val scope = rememberCoroutineScope()
    var changing by remember { mutableStateOf(account.needsReconnect) }
    var password by remember { mutableStateOf("") }
    var removing by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf<Pair<Int, MailFailure>?>(null) }
    fun attempt(title: Int, job: suspend () -> Unit) {
        busy = true
        failed = null
        scope.launch {
            try { job() } catch (e: MailFailure) { failed = title to e } finally { password = ""; busy = false }
        }
    }
    Column(Modifier.fillMaxWidth().testTag("mail-account"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(Modifier.heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            AccountDot(account.color)
            Text(account.address, Modifier.weight(1f), style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (account.needsReconnect) {
            if (account.isGmail) MailNote(stringResource(R.string.mexerica_mail_error_gmail_reconnect), true, stringResource(R.string.mexerica_mail_open_connectors), onAction = openConnectors)
            else MailNote(stringResource(R.string.mexerica_mail_password_refused), attention = true)
        }
        if (changing && !account.isGmail) {
            PasswordField(R.string.mexerica_mail_new_password, password, !busy) { password = it }
            Button(enabled = !busy && password.isNotEmpty(), modifier = Modifier.heightIn(min = 48.dp).testTag("mail-save-password"), onClick = {
                val typed = password
                attempt(R.string.mexerica_mail_update_account_failed) { box.put(api.changePassword(account.id, typed)); changing = false }
            }) { Text(stringResource(R.string.mexerica_mail_save_password)) }
        }
        failed?.let { (title, failure) -> MailNote(problem(title, failure), attention = true) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (!changing && !account.isGmail) TextButton(onClick = { changing = true }, Modifier.heightIn(min = 48.dp)) { Text(stringResource(R.string.mexerica_mail_change_password)) }
            TextButton(onClick = { removing = true }, Modifier.heightIn(min = 48.dp).testTag("mail-remove"), enabled = !busy) {
                Text(stringResource(R.string.mexerica_mail_remove_account), color = MaterialTheme.colorScheme.error)
            }
        }
    }
    if (removing) MailConfirm(stringResource(R.string.mexerica_mail_remove_account_title, account.address), stringResource(R.string.mexerica_mail_remove_account_body),
        stringResource(R.string.mexerica_mail_remove_account), onDismiss = { removing = false }) {
        removing = false
        attempt(R.string.mexerica_mail_remove_account_failed) { api.removeAccount(account.id); box.removed(account.id) }
    }
}

@Composable
private fun TurnOff(store: MailStore) {
    val scope = rememberCoroutineScope()
    var asking by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf<MailFailure?>(null) }
    failed?.let { MailNote(problem(R.string.mexerica_mail_turn_off_failed, it), attention = true) }
    OutlinedButton(onClick = { asking = true }, Modifier.heightIn(min = 48.dp).testTag("mail-turn-off")) { Text(stringResource(R.string.mexerica_mail_turn_off)) }
    if (asking) MailConfirm(stringResource(R.string.mexerica_mail_turn_off_title), stringResource(R.string.mexerica_mail_turn_off_body),
        stringResource(R.string.mexerica_mail_turn_off), onDismiss = { asking = false }) {
        asking = false
        scope.launch { try { store.state = store.api.deactivate() } catch (e: MailFailure) { failed = e } }
    }
}

@Composable
private fun Field(label: Int, value: String, enabled: Boolean, tag: String, keyboard: KeyboardType, max: Int, onChange: (String) -> Unit) = OutlinedTextField(
    value = value,
    onValueChange = { onChange(MailRules.oneLine(it).take(max)) },
    label = { Text(stringResource(label)) },
    enabled = enabled,
    singleLine = true,
    keyboardOptions = KeyboardOptions(keyboardType = keyboard, autoCorrectEnabled = keyboard == KeyboardType.Text,
        capitalization = if (keyboard == KeyboardType.Text) KeyboardCapitalization.Words else KeyboardCapitalization.None),
    modifier = Modifier.fillMaxWidth().testTag(tag),
)

@Composable
private fun PasswordField(label: Int, value: String, enabled: Boolean, onChange: (String) -> Unit) = OutlinedTextField(
    value = value,
    onValueChange = { onChange(it.take(1024)) },
    label = { Text(stringResource(label)) },
    enabled = enabled,
    singleLine = true,
    visualTransformation = PasswordVisualTransformation(),
    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false),
    modifier = Modifier.fillMaxWidth().testTag("mail-password"),
)

@Composable
private fun Server(title: Int, value: Pair<String, Int>, ports: List<Pair<Int, String>>, enabled: Boolean, tag: String, onChange: (Pair<String, Int>) -> Unit) {
    Field(title, value.first, enabled, tag, KeyboardType.Uri, 253) { onChange(it to value.second) }
    Choice(stringResource(R.string.mexerica_mail_port_of, stringResource(title)), value.second, ports, enabled, "$tag-port") { onChange(value.first to it) }
}

@Composable
private fun <T> Choice(label: Int, value: T, options: List<Pair<T, String>>, enabled: Boolean, tag: String, onChange: (T) -> Unit) =
    Choice(stringResource(label), value, options, enabled, tag, onChange)

@Composable
private fun <T> Choice(label: String, value: T, options: List<Pair<T, String>>, enabled: Boolean, tag: String, onChange: (T) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(enabled = enabled, role = Role.DropdownList) { open = true }.testTag(tag),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text(label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(options.firstOrNull { it.first == value }?.second.orEmpty(), style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Icon(Icons.Outlined.ExpandMore, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            options.forEach { (option, name) -> DropdownMenuItem(text = { Text(name) }, onClick = { open = false; onChange(option) }) }
        }
    }
}
