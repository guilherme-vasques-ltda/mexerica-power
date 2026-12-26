package ai.nuphos.android.mexerica.home

import ai.nuphos.android.R
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp

@Composable
internal fun GeneratedBadge(source: String?) {
    if (source != "agent" && source != "automation") return
    val colors = MaterialTheme.colorScheme
    Text(
        stringResource(R.string.mexerica_home_auto_generated),
        modifier = Modifier.background(colors.onSurface.copy(alpha = 0.08f), RoundedCornerShape(12.dp))
            .padding(horizontal = 8.dp, vertical = 2.dp),
        color = colors.onSurfaceVariant,
        style = MaterialTheme.typography.labelSmall,
    )
}
