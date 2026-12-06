package ai.nuphos.android.mexerica.whatsapp

import ai.nuphos.android.R
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

/** The notice the owner accepts before the first pairing, in this app's translation of the server's version. */
@Composable
internal fun RiskNotice(model: WhatsappModel) {
    val scope = rememberCoroutineScope()
    Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.secondaryContainer, MaterialTheme.shapes.small).padding(12.dp)
        .testTag("mexerica-whatsapp-risk"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(stringResource(R.string.mexerica_whatsapp_risk_title), style = MaterialTheme.typography.titleSmall,
            color = MaterialTheme.colorScheme.onSecondaryContainer)
        Text(stringResource(R.string.mexerica_whatsapp_risk_body), style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSecondaryContainer)
        Button(onClick = { scope.launch { model.acceptRisk() } }, enabled = !model.busy,
            modifier = Modifier.align(Alignment.End).testTag("mexerica-whatsapp-risk-accept")) {
            Text(stringResource(R.string.mexerica_whatsapp_risk_accept))
        }
    }
}

/**
 * Pairing with a code: the owner types the number with its country code and types the code on that phone. A QR is
 * not offered here, since the phone showing it is usually the one that would have to scan it.
 */
@Composable
internal fun Pairing(model: WhatsappModel) {
    val scope = rememberCoroutineScope()
    val code = model.code
    if (code != null) {
        Column(Modifier.fillMaxWidth().testTag("mexerica-whatsapp-code"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.mexerica_whatsapp_code_title), style = MaterialTheme.typography.titleSmall)
            Text(code, style = MaterialTheme.typography.headlineMedium, fontFamily = FontFamily.Monospace,
                modifier = Modifier.align(Alignment.CenterHorizontally))
            Text(stringResource(R.string.mexerica_whatsapp_code_steps), style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant)
            TextButton(onClick = { scope.launch { model.cancelPairing() } }, enabled = !model.busy,
                modifier = Modifier.align(Alignment.End).testTag("mexerica-whatsapp-code-cancel")) {
                Text(stringResource(R.string.cancel))
            }
        }
        return
    }
    var phone by remember { mutableStateOf("") }
    val digits = WhatsappContract.phoneDigits(phone)
    Column(Modifier.fillMaxWidth().testTag("mexerica-whatsapp-pair"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(stringResource(R.string.mexerica_whatsapp_pair_title), style = MaterialTheme.typography.titleSmall)
        OutlinedTextField(phone, { typed -> phone = typed.filter { it.isDigit() || it in "+ -()" }.take(24) },
            Modifier.fillMaxWidth().testTag("mexerica-whatsapp-phone"), singleLine = true, enabled = !model.busy,
            label = { Text(stringResource(R.string.mexerica_whatsapp_phone_label)) },
            placeholder = { Text(stringResource(R.string.mexerica_whatsapp_phone_hint)) },
            isError = phone.isNotBlank() && digits == null,
            supportingText = { Text(stringResource(R.string.mexerica_whatsapp_phone_help)) },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone))
        Button(onClick = { digits?.let { scope.launch { model.pair(it) } } }, enabled = digits != null && !model.busy,
            modifier = Modifier.align(Alignment.End).testTag("mexerica-whatsapp-get-code")) {
            Text(stringResource(R.string.mexerica_whatsapp_get_code))
        }
    }
}
