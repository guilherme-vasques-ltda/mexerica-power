package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.model.ConnectorError
import ai.nuphos.android.model.ConnectorField
import ai.nuphos.android.model.ConnectorFieldKind
import ai.nuphos.android.model.ConnectorProvider
import ai.nuphos.android.session.ConnectorsStore
import ai.nuphos.android.ui.profile.PushedPage
import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import coil3.ImageLoader
import kotlinx.coroutines.launch

/**
 * Connecting a team service by its keys, as a page pushed over the catalog (the same pattern as Desktop's
 * connection page): the service's logo, name and what it lets the Bots do, each field with its name above it
 * and a short help, the link to where the key comes from, and Connect always in reach at the bottom.
 */
@Composable
internal fun ConnectorFormPage(provider: ConnectorProvider, store: ConnectorsStore, logoLoader: ImageLoader, onClose: () -> Unit) {
    // Secrets are ephemeral and are discarded when this page leaves composition.
    var values by remember(provider.key) { mutableStateOf<Map<String, String>>(emptyMap()) }
    var submitted by remember { mutableStateOf(false) }
    val validation = provider.validate(values)
    val scope = rememberCoroutineScope()
    val uri = LocalUriHandler.current
    PushedPage(stringResource(R.string.connectors_connect), onClose, titleTag = "connector-form-title", backTag = "connector-form-back") {
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp)
            .testTag("connector-form-panel")) {
            val firstSecret = provider.fields.firstOrNull { it.kind == ConnectorFieldKind.Secret }
            val either = ConnectorGuides.either(provider.key)
            Row(Modifier.fillMaxWidth().padding(top = 8.dp, bottom = if (firstSecret == null) 8.dp else 24.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Surface(shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surfaceVariant, modifier = Modifier.size(56.dp)) {
                    Box(contentAlignment = Alignment.Center) { MexericaConnectorLogo(provider.key, logoLoader, 30.dp) }
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(provider.title, style = MaterialTheme.typography.titleLarge, modifier = Modifier.semantics { heading() })
                    ConnectorGuides.summary(provider.key)?.let {
                        Text(stringResource(it), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
            if (firstSecret == null) {
                GuideLink(provider.key, R.string.mexerica_connector_get_setup) { uri.openUri(it) }
                provider.note?.let { note ->
                    Text(stringResource(note), Modifier.padding(bottom = 24.dp), style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            Column(Modifier.testTag("connector-form-list"), verticalArrangement = Arrangement.spacedBy(24.dp)) {
                provider.fields.forEach { field ->
                    val error = if (submitted) validation.errors[field.key] else null
                    val optional = !(either != null && field.kind == ConnectorFieldKind.Secret) && !field.required
                    if (field == firstSecret) Column(Modifier.padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        either?.let {
                            Text(stringResource(it), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        GuideLink(provider.key, R.string.mexerica_connector_get_key) { uri.openUri(it) }
                        FormField(provider, field, values[field.key].orEmpty(), error, !store.busy, optional) { values = values + (field.key to it) }
                    } else FormField(provider, field, values[field.key].orEmpty(), error, !store.busy, optional) {
                        values = values + (field.key to it)
                    }
                }
            }
            if (firstSecret != null) {
                Text(stringResource(R.string.mexerica_connector_help_secret), Modifier.padding(top = 24.dp),
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                provider.note?.let { note ->
                    Text(stringResource(note), Modifier.padding(top = 12.dp), style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            store.actionError?.let { error ->
                Text(error, Modifier.padding(top = 16.dp).semantics { liveRegion = LiveRegionMode.Assertive },
                    style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
            }
            Spacer(Modifier.height(24.dp))
        }
        HorizontalDivider(color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f))
        Box(Modifier.fillMaxWidth().imePadding().navigationBarsPadding().padding(horizontal = 16.dp, vertical = 12.dp)) {
            Button(onClick = {
                submitted = true
                if (validation.valid) scope.launch { if (store.bind(provider, values)) { values = emptyMap(); onClose() } }
            }, enabled = store.canAdd, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("connector-save")) {
                if (store.busy) CircularProgressIndicator(Modifier.padding(end = 8.dp).size(16.dp), strokeWidth = 2.dp,
                    color = MaterialTheme.colorScheme.onPrimary)
                Text(stringResource(if (store.busy) R.string.connectors_connecting else R.string.connectors_connect))
            }
        }
    }
}

@Composable
private fun FormField(provider: ConnectorProvider, field: ConnectorField, value: String, error: ConnectorError?, enabled: Boolean,
                      optional: Boolean, onChange: (String) -> Unit) {
    val title = stringResource(field.title)
    val name = if (optional) stringResource(R.string.connectors_field_optional, title) else title
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(name, style = MaterialTheme.typography.labelLarge, modifier = Modifier.clearAndSetSemantics {})
        if (field.kind == ConnectorFieldKind.Region) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("us", "uk").forEach { region ->
                FilterChip(selected = value.ifEmpty { "us" } == region, onClick = { onChange(region) },
                    label = { Text(region.uppercase()) }, enabled = enabled)
            }
        } else OutlinedTextField(
            value = value, onValueChange = onChange, singleLine = true, enabled = enabled, isError = error != null,
            visualTransformation = if (field.kind == ConnectorFieldKind.Secret) PasswordVisualTransformation() else VisualTransformation.None,
            keyboardOptions = KeyboardOptions(autoCorrectEnabled = false, keyboardType = when (field.kind) {
                ConnectorFieldKind.Secret -> KeyboardType.Password
                ConnectorFieldKind.Url -> KeyboardType.Uri
                ConnectorFieldKind.Email -> KeyboardType.Email
                else -> KeyboardType.Text
            }),
            modifier = Modifier.fillMaxWidth().semantics { contentDescription = name }.testTag("connector-field-${field.key}"))
        val help = error?.let { errorWords(it, title, field.max) } ?: ConnectorGuides.help(field)?.let { if (it == R.string.mexerica_connector_help_url) stringResource(it, provider.title) else stringResource(it) }
        help?.let {
            Text(it, style = MaterialTheme.typography.bodySmall,
                color = if (error != null) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

/** The service's own page about its key, or about setting it up when it has no key; nothing when there is none. */
@Composable
private fun GuideLink(key: String, @StringRes words: Int, open: (String) -> Unit) {
    val url = ConnectorGuides.url(key) ?: return
    TextButton(onClick = { open(url) }, contentPadding = PaddingValues(horizontal = 0.dp),
        modifier = Modifier.heightIn(min = 48.dp).testTag("connector-form-guide")) {
        Text(stringResource(words))
        Icon(Icons.AutoMirrored.Outlined.OpenInNew, null, Modifier.padding(start = 6.dp).size(16.dp))
    }
}

@Composable
private fun errorWords(error: ConnectorError, title: String, max: Int) = when (error) {
    ConnectorError.Required -> stringResource(R.string.connectors_error_required, title)
    ConnectorError.TooLong -> stringResource(R.string.connectors_error_too_long, max)
    ConnectorError.Invalid -> stringResource(R.string.connectors_error_invalid, title)
    ConnectorError.NeedApiToken -> stringResource(R.string.connectors_error_need_api_token)
    ConnectorError.NeedTokenOrLogin -> stringResource(R.string.connectors_error_need_token_or_login)
}

/** What the connect page says about each service: what it lets the Bots do, a field's help, and where its key comes from. */
internal object ConnectorGuides {
    @StringRes
    fun summary(key: String): Int? = when (key) {
        "aws" -> R.string.mexerica_connector_summary_aws
        "azure" -> R.string.mexerica_connector_summary_azure
        "linode" -> R.string.mexerica_connector_summary_linode
        "hetzner" -> R.string.mexerica_connector_summary_hetzner
        "zeabur" -> R.string.mexerica_connector_summary_zeabur
        "betterstack" -> R.string.mexerica_connector_summary_betterstack
        "uptimeKuma" -> R.string.mexerica_connector_summary_uptime_kuma
        "grafana" -> R.string.mexerica_connector_summary_grafana
        "tailscale" -> R.string.mexerica_connector_summary_tailscale
        "vanta" -> R.string.mexerica_connector_summary_vanta
        "secureframe" -> R.string.mexerica_connector_summary_secureframe
        "sonarqube" -> R.string.mexerica_connector_summary_sonarqube
        "notion" -> R.string.mexerica_connector_summary_notion
        "upstash" -> R.string.mexerica_connector_summary_upstash
        "resend" -> R.string.mexerica_connector_summary_resend
        else -> null
    }

    /** The service's own page that says how to create the key; a service without one shows no link. */
    fun url(key: String): String? = when (key) {
        "aws" -> "https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_create_for-user.html"
        "azure" -> "https://learn.microsoft.com/entra/workload-id/workload-identity-federation-create-trust"
        "linode" -> "https://cloud.linode.com/profile/tokens"
        "hetzner" -> "https://docs.hetzner.com/cloud/api/getting-started/generating-api-token/"
        "betterstack" -> "https://betterstack.com/docs/uptime/api/getting-started-with-uptime-api/"
        "uptimeKuma" -> "https://github.com/louislam/uptime-kuma/wiki/API-Keys"
        "grafana" -> "https://grafana.com/docs/grafana/latest/administration/service-accounts/"
        "tailscale" -> "https://tailscale.com/kb/1215/oauth-clients"
        "vanta" -> "https://app.vanta.com/settings/developer-console"
        "secureframe" -> "https://developer.secureframe.com"
        "sonarqube" -> "https://docs.sonarsource.com/sonarqube-server/latest/user-guide/managing-tokens/"
        "notion" -> "https://www.notion.so/my-integrations"
        "upstash" -> "https://console.upstash.com/account/api"
        "resend" -> "https://resend.com/api-keys"
        else -> null
    }

    /** A short help under a field: the name, or the address (which takes the service's name). */
    @StringRes
    fun help(field: ConnectorField): Int? = when {
        field.key == "label" || field.key == "name" -> R.string.mexerica_connector_help_label
        field.kind == ConnectorFieldKind.Url -> R.string.mexerica_connector_help_url
        else -> null
    }

    /** For a service whose keys are each optional, which of them it needs, said before the person types. */
    @StringRes
    fun either(key: String): Int? = when (key) {
        "betterstack" -> R.string.mexerica_connector_either_betterstack
        "uptimeKuma" -> R.string.mexerica_connector_either_uptime_kuma
        else -> null
    }
}
