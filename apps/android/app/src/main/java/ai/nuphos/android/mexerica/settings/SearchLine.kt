package ai.nuphos.android.mexerica.settings

import ai.nuphos.android.R
import ai.nuphos.android.ui.theme.IosText
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

/** A field that filters the list under it as the person types. [modifier] is the field's own card. */
@Composable
fun SearchLine(value: String, onChange: (String) -> Unit, label: String, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    Row(modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(colors.surface).heightIn(min = 50.dp).padding(start = 14.dp),
        verticalAlignment = Alignment.CenterVertically) {
        Icon(painterResource(R.drawable.mexerica_home_search), null, Modifier.size(20.dp), tint = colors.onSurfaceVariant)
        Box(Modifier.weight(1f).padding(horizontal = 10.dp, vertical = 12.dp)) {
            if (value.isEmpty()) Text(label, style = IosText.body, color = colors.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            BasicTextField(value, onChange, Modifier.fillMaxWidth().semantics { contentDescription = label }, singleLine = true,
                textStyle = IosText.body.copy(color = colors.onSurface), cursorBrush = SolidColor(colors.onSurface),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false, imeAction = ImeAction.Search))
        }
        if (value.isNotEmpty()) IconButton(onClick = { onChange("") }) {
            Icon(painterResource(R.drawable.mexerica_home_x), stringResource(R.string.mexerica_home_search_clear), Modifier.size(18.dp), tint = colors.onSurfaceVariant)
        }
    }
}
