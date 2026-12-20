// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.mexerica.legal

import ai.nuphos.android.R
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.profile.ProfileSheet
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

@Composable
fun LegalConsentScreen(user: NuphosUser) {
    val auth = LocalAuthSession.current
    val status = auth.legalConsentStatus
    var termsChecked by remember(auth.generation, status?.terms?.accepted) {
        mutableStateOf(status?.terms?.accepted == true)
    }
    var privacyChecked by remember(auth.generation, status?.privacy?.accepted) {
        mutableStateOf(status?.privacy?.accepted == true)
    }
    var readingDoc by remember { mutableStateOf<LegalDocId?>(null) }
    var showAccount by remember(auth.generation) { mutableStateOf(false) }

    val canAccept = termsChecked && privacyChecked && !auth.legalConsentBusy && status != null

    Column(
        Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .safeDrawingPadding()
            .padding(horizontal = 24.dp, vertical = 16.dp),
    ) {
        Column(
            Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState()),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Spacer(Modifier.height(8.dp))
            Image(
                painterResource(R.drawable.mexerica_berga_combinado),
                contentDescription = null,
                modifier = Modifier.size(84.dp),
            )
            Text(
                stringResource(R.string.mexerica_legal_title),
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.SemiBold,
                textAlign = TextAlign.Center,
            )
            Text(
                stringResource(R.string.mexerica_legal_lead),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )

            if (status != null) {
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = MaterialTheme.colorScheme.surface,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column {
                        LegalDocCheckRow(
                            title = stringResource(R.string.mexerica_legal_terms),
                            status = status.terms,
                            checked = termsChecked,
                            enabled = !auth.legalConsentBusy,
                            onCheckedChange = { termsChecked = it },
                            onRead = { readingDoc = LegalDocId.Terms },
                        )
                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                        LegalDocCheckRow(
                            title = stringResource(R.string.mexerica_legal_privacy),
                            status = status.privacy,
                            checked = privacyChecked,
                            enabled = !auth.legalConsentBusy,
                            onCheckedChange = { privacyChecked = it },
                            onRead = { readingDoc = LegalDocId.Privacy },
                        )
                    }
                }
            } else if (auth.legalConsentError != null) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        auth.legalConsentError.orEmpty(),
                        color = MaterialTheme.colorScheme.error,
                        textAlign = TextAlign.Center,
                    )
                    OutlinedButton(onClick = { auth.loadLegalConsent() }, enabled = !auth.legalConsentBusy) {
                        Text(stringResource(R.string.mexerica_legal_try_again))
                    }
                }
            } else {
                CircularProgressIndicator(Modifier.padding(24.dp))
            }

            if (status != null && auth.legalConsentError != null) {
                Text(
                    auth.legalConsentError.orEmpty(),
                    color = MaterialTheme.colorScheme.error,
                    style = MaterialTheme.typography.bodySmall,
                    textAlign = TextAlign.Center,
                )
            }
        }

        Column(
            Modifier.fillMaxWidth().padding(top = 12.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Button(
                onClick = {
                    status?.let {
                        auth.acceptLegalConsent(it.terms.requiredVersion, it.privacy.requiredVersion)
                    }
                },
                enabled = canAccept,
                shape = RoundedCornerShape(10.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(
                    stringResource(
                        if (auth.legalConsentBusy) R.string.mexerica_legal_saving
                        else R.string.mexerica_legal_accept_continue,
                    ),
                )
            }
            if (!termsChecked || !privacyChecked) {
                Text(
                    stringResource(R.string.mexerica_legal_check_both_hint),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )
            }
            TextButton(onClick = { showAccount = true }, enabled = !auth.legalConsentBusy) {
                Text(stringResource(R.string.profile_consent_not_now))
            }
        }
    }

    readingDoc?.let { doc ->
        LegalDocumentSheet(doc = doc, onDismiss = { readingDoc = null })
    }
    if (showAccount) {
        ProfileSheet(user) { showAccount = false }
    }
}

@Composable
private fun LegalDocCheckRow(
    title: String,
    status: LegalDocStatus,
    checked: Boolean,
    enabled: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    onRead: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(enabled = enabled) { onCheckedChange(!checked) }
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Checkbox(checked = checked, onCheckedChange = onCheckedChange, enabled = enabled)
        Column(Modifier.weight(1f).padding(horizontal = 4.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                LegalStatusBadge(status.accepted)
                Text(
                    "v${status.requiredVersion}",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        OutlinedButton(onClick = onRead, enabled = enabled) {
            Text(stringResource(R.string.mexerica_legal_read))
        }
    }
}

@Composable
fun LegalStatusBadge(accepted: Boolean) {
    val bg = if (accepted) Color(0x243A7023) else Color(0x24B83A0A)
    val fg = if (accepted) Color(0xFF2E5C1B) else Color(0xFF9A4805)
    Box(
        Modifier
            .background(bg, RoundedCornerShape(999.dp))
            .padding(horizontal = 7.dp, vertical = 2.dp),
    ) {
        Text(
            stringResource(if (accepted) R.string.mexerica_legal_accepted else R.string.mexerica_legal_pending),
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            color = fg,
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LegalDocumentSheet(doc: LegalDocId, onDismiss: () -> Unit) {
    val auth = LocalAuthSession.current
    val uri = LocalUriHandler.current
    val unavailable = stringResource(R.string.mexerica_legal_unavailable)
    var loading by remember(doc) { mutableStateOf(true) }
    var payload by remember(doc) { mutableStateOf<LegalDocumentPayload?>(null) }
    var error by remember(doc) { mutableStateOf<String?>(null) }
    var attempt by remember(doc) { mutableIntStateOf(0) }

    LaunchedEffect(doc, attempt, auth.token) {
        loading = true
        error = null
        val token = auth.token
        if (token == null) {
            loading = false
            return@LaunchedEffect
        }
        try {
            payload = LegalConsentApi(token).document(doc)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            error = unavailable
        } finally {
            loading = false
        }
    }

    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Image(
                        painterResource(R.drawable.mexerica_berga_combinado),
                        contentDescription = null,
                        modifier = Modifier.size(28.dp),
                    )
                    Text(
                        payload?.title ?: stringResource(
                            if (doc == LegalDocId.Terms) R.string.mexerica_legal_terms
                            else R.string.mexerica_legal_privacy,
                        ),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
                TextButton(onClick = onDismiss) {
                    Text(stringResource(R.string.mexerica_legal_close))
                }
            }
            HorizontalDivider()
            Column(
                Modifier
                    .fillMaxWidth()
                    .weight(1f, fill = false)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                when {
                    loading -> Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator()
                    }
                    error != null -> {
                        Text(error.orEmpty(), color = MaterialTheme.colorScheme.error)
                        OutlinedButton(onClick = { attempt++ }) {
                            Text(stringResource(R.string.mexerica_legal_try_again))
                        }
                    }
                    payload?.unavailable == true -> {
                        Text(stringResource(R.string.mexerica_legal_unavailable))
                        OutlinedButton(onClick = { attempt++ }) {
                            Text(stringResource(R.string.mexerica_legal_try_again))
                        }
                    }
                    payload != null -> {
                        val loaded = payload!!
                        loaded.updatedLabel?.let {
                            Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        loaded.sections.forEach { section ->
                            section.heading?.let {
                                Text(it, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                            }
                            section.paragraphs.forEach { paragraph ->
                                Text(paragraph, style = MaterialTheme.typography.bodyMedium)
                            }
                        }
                    }
                }
            }
            Row(
                Modifier.fillMaxWidth().padding(top = 6.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                TextButton(onClick = { uri.openUri(payload?.url ?: doc.fallbackUrl) }) {
                    Text(stringResource(R.string.mexerica_legal_open_site))
                }
                Button(onClick = onDismiss) {
                    Text(stringResource(R.string.mexerica_legal_close))
                }
            }
        }
    }
}

@Composable
fun LegalConsentAccountSection() {
    val auth = LocalAuthSession.current
    val status = auth.legalConsentStatus ?: return
    var readingDoc by remember { mutableStateOf<LegalDocId?>(null) }

    Column(Modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Image(
                painterResource(R.drawable.mexerica_berga_combinado),
                contentDescription = null,
                modifier = Modifier.size(34.dp),
            )
            Spacer(Modifier.width(10.dp))
            Column {
                Text(
                    stringResource(R.string.mexerica_legal_section_title),
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    stringResource(R.string.mexerica_legal_section_sub),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        HorizontalDivider(Modifier.padding(start = 16.dp), color = MaterialTheme.colorScheme.outlineVariant)
        AccountLegalRow(
            title = stringResource(R.string.mexerica_legal_terms),
            status = status.terms,
            onRead = { readingDoc = LegalDocId.Terms },
        )
        HorizontalDivider(Modifier.padding(start = 16.dp), color = MaterialTheme.colorScheme.outlineVariant)
        AccountLegalRow(
            title = stringResource(R.string.mexerica_legal_privacy),
            status = status.privacy,
            onRead = { readingDoc = LegalDocId.Privacy },
        )
    }

    readingDoc?.let { doc ->
        LegalDocumentSheet(doc = doc, onDismiss = { readingDoc = null })
    }
}

@Composable
private fun AccountLegalRow(title: String, status: LegalDocStatus, onRead: () -> Unit) {
    val version = status.version ?: status.requiredVersion
    val formattedDate = remember(status.acceptedAt) { formatIsoDate(status.acceptedAt) }
    val subtitle = if (status.accepted && formattedDate != null) {
        stringResource(R.string.mexerica_legal_version_accepted, version, formattedDate)
    } else {
        stringResource(R.string.mexerica_legal_version_pending, version)
    }
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(title, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
                LegalStatusBadge(status.accepted)
            }
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        OutlinedButton(onClick = onRead) {
            Text(stringResource(R.string.mexerica_legal_read))
        }
    }
}

private fun formatIsoDate(iso: String?): String? {
    if (iso.isNullOrBlank()) return null
    return runCatching {
        val instant = Instant.parse(iso)
        DateTimeFormatter.ofLocalizedDateTime(FormatStyle.SHORT)
            .withZone(ZoneId.systemDefault())
            .format(instant)
    }.getOrNull()
}
