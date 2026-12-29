package ai.nuphos.android.mexerica.about

import ai.nuphos.android.R
import ai.nuphos.android.ui.profile.PushedPage
import android.os.Build
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

private val labels = mapOf(
    AboutLinkId.documentation to R.string.mexerica_about_documentation,
    AboutLinkId.website to R.string.mexerica_about_website,
    AboutLinkId.support to R.string.mexerica_about_support,
    AboutLinkId.terms to R.string.mexerica_about_terms,
    AboutLinkId.privacy to R.string.mexerica_about_privacy,
    AboutLinkId.security to R.string.mexerica_about_security,
    AboutLinkId.subprocessors to R.string.mexerica_about_subprocessors,
    AboutLinkId.license to R.string.mexerica_about_license,
    AboutLinkId.notices to R.string.mexerica_about_notices,
    AboutLinkId.artLicense to R.string.mexerica_about_art_license,
    AboutLinkId.desktopDownload to R.string.mexerica_about_desktop,
    AboutLinkId.iosBeta to R.string.mexerica_about_ios_beta,
    AboutLinkId.chromeStore to R.string.mexerica_about_chrome,
)

private val groups = listOf(
    AboutLinkGroup.help to R.string.mexerica_about_help,
    AboutLinkGroup.legal to R.string.mexerica_about_policies,
    AboutLinkGroup.downloads to R.string.mexerica_about_downloads,
)

/** Version, help, policies and official downloads; nothing from the account and no Android store or file. */
@Composable
internal fun MexericaAboutPage(onDismiss: () -> Unit) {
    val context = LocalContext.current
    val uri = LocalUriHandler.current
    val links = AboutLinks.forLocale(LocalConfiguration.current.locales[0].toLanguageTag())
    val version = remember { installedAboutVersion() }
    var status by remember { mutableStateOf<Int?>(null) }
    var openFailed by remember { mutableStateOf(false) }
    PushedPage(stringResource(R.string.mexerica_about_title), onDismiss, titleTag = "about-title") {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(stringResource(R.string.mexerica_about_version), style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (version != null) {
                    SelectionContainer {
                        Text(version, style = MaterialTheme.typography.titleMedium, modifier = Modifier.testTag("about-version"))
                    }
                    OutlinedButton(onClick = {
                        val result = copyInstalledAboutVersion(context, version)
                        status = when {
                            result != AboutCopyResult.done -> R.string.mexerica_about_copy_failed
                            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU -> null
                            else -> R.string.mexerica_about_copied
                        }
                    }, modifier = Modifier.heightIn(min = 48.dp)) { Text(stringResource(R.string.mexerica_about_copy)) }
                } else {
                    Text(stringResource(R.string.mexerica_about_version_unavailable), style = MaterialTheme.typography.bodyLarge)
                }
                val message = status?.let { stringResource(it) }
                    ?: if (openFailed) stringResource(R.string.mexerica_about_open_failed) else null
                if (message != null) Text(message, style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
            }
            for ((group, title) in groups) {
                Column {
                    Text(stringResource(title), style = MaterialTheme.typography.titleSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(bottom = 4.dp).semantics { heading() })
                    for (link in links.filter { it.group == group }) {
                        AboutLinkRow(
                            label = stringResource(labels.getValue(link.id)),
                            note = if (link.id == AboutLinkId.iosBeta) stringResource(R.string.mexerica_about_ios_beta_note) else null,
                            tag = "about-link-${link.id.name}",
                        ) {
                            openFailed = runCatching { uri.openUri(link.href) }.isFailure
                        }
                    }
                    if (group == AboutLinkGroup.legal) Text(stringResource(R.string.mexerica_about_policy_note),
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 4.dp))
                }
            }
        }
    }
}

@Composable
private fun AboutLinkRow(label: String, note: String?, tag: String, onClick: () -> Unit) {
    TextButton(onClick = onClick, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag(tag),
        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 6.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(label, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurface)
                if (note != null) Text(note, style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Icon(painterResource(R.drawable.inbox_lucide_arrow_up_right), contentDescription = null,
                modifier = Modifier.size(16.dp), tint = MaterialTheme.colorScheme.outline)
        }
    }
}
