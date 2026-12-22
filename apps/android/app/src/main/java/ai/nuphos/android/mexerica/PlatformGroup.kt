package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.ui.LocalAuthSession
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** The read-only Mexerica Plugins group of the Connectors list; empty until the server announces the platform. */
class PlatformGroupState internal constructor(internal val cards: List<PlatformCard>, internal val empty: Boolean) {
    internal companion object { val Off = PlatformGroupState(emptyList(), false) }
}

@Composable
internal fun rememberPlatformGroup(teamId: String?): PlatformGroupState {
    val token = LocalAuthSession.current.token
    var cards by remember(teamId, token) { mutableStateOf<PlatformGroupState?>(null) }
    LaunchedEffect(teamId, token) {
        cards = null
        if (teamId == null || token == null) return@LaunchedEffect
        cards = when (val result = PlatformCatalogApi(token).read(teamId)) {
            is PlatformResult.Available -> PlatformGroupState(PlatformCatalogContract.cards(result.plugins), result.plugins.isEmpty())
            PlatformResult.NotAvailable -> null
        }
    }
    return cards ?: PlatformGroupState.Off
}

internal fun LazyListScope.platformGroup(group: PlatformGroupState) {
    if (group.cards.isEmpty() && !group.empty) return
    item(key = "mexerica-platform-title") {
        Text(stringResource(R.string.mexerica_platform_title), Modifier.padding(start = 12.dp, top = 20.dp, bottom = 8.dp).semantics { heading() },
            fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    if (group.empty) item(key = "mexerica-platform-empty") {
        Text(stringResource(R.string.mexerica_platform_empty), Modifier.fillMaxWidth().padding(horizontal = 12.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    itemsIndexed(group.cards, key = { _, card -> "mexerica-platform:${card.key}" }) { index, card -> PlatformCardRow(card, index, group.cards.size) }
}

@Composable
private fun PlatformCardRow(card: PlatformCard, index: Int, size: Int) {
    val shape = RoundedCornerShape(
        topStart = if (index == 0) 20.dp else 0.dp, topEnd = if (index == 0) 20.dp else 0.dp,
        bottomStart = if (index == size - 1) 20.dp else 0.dp, bottomEnd = if (index == size - 1) 20.dp else 0.dp)
    Surface(color = MaterialTheme.colorScheme.surface, shape = shape, modifier = Modifier.fillMaxWidth().testTag("mexerica-platform-card-${card.key}")) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp)) {
            Text(card.name ?: stringResource(R.string.mexerica_platform_title), fontSize = 15.sp, lineHeight = 20.sp)
            Text("${stringResource(card.status.text)} · ${stringResource(card.origin)} · ${card.version}", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            val description = card.descriptionRes?.let { stringResource(it) } ?: card.description
            if (description.isNotEmpty()) Text(description, fontSize = 13.sp, modifier = Modifier.padding(top = 4.dp))
            Text(stringResource(card.status.reason), fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 4.dp))
        }
    }
}
