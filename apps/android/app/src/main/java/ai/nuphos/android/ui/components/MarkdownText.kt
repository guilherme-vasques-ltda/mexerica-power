// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.ui.components

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.rememberTransformableState
import androidx.compose.foundation.gestures.transformable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.foundation.text.appendInlineContent
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.isSpecified
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.takeOrElse
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.FirstBaseline
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.UriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.unit.times
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.core.view.WindowCompat
import ai.nuphos.android.R
import ai.nuphos.android.mexerica.chatui.CalloutCard
import ai.nuphos.android.mexerica.chatui.parseCalloutBlockQuote
import ai.nuphos.android.mexerica.chatui.ReadOnlyTaskCheckbox
import ai.nuphos.android.mexerica.chatui.ReadOnlyTaskList
import ai.nuphos.android.mexerica.chatui.parseTaskListBlock
import ai.nuphos.android.ui.theme.IosColor
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalMuted
import coil3.compose.AsyncImagePainter
import coil3.compose.rememberAsyncImagePainter
import com.mikepenz.markdown.compose.LocalMarkdownDimens
import com.mikepenz.markdown.compose.components.CurrentComponentsBridge
import com.mikepenz.markdown.compose.components.MarkdownComponent
import com.mikepenz.markdown.compose.components.MarkdownComponentModel
import com.mikepenz.markdown.compose.components.MarkdownComponents
import com.mikepenz.markdown.compose.components.markdownComponents
import com.mikepenz.markdown.compose.elements.MarkdownCodeBlock
import com.mikepenz.markdown.compose.elements.MarkdownCodeFence
import com.mikepenz.markdown.compose.elements.MarkdownListItems
import com.mikepenz.markdown.compose.elements.MarkdownTable
import com.mikepenz.markdown.compose.elements.MarkdownTableHeader
import com.mikepenz.markdown.compose.elements.MarkdownTableRow
import com.mikepenz.markdown.compose.elements.listDepth
import com.mikepenz.markdown.m3.Markdown
import com.mikepenz.markdown.m3.elements.MarkdownCheckBox
import com.mikepenz.markdown.m3.markdownColor
import com.mikepenz.markdown.m3.markdownTypography
import com.mikepenz.markdown.model.MarkdownAnimations
import com.mikepenz.markdown.model.MarkdownAnnotator
import com.mikepenz.markdown.model.MarkdownColors
import com.mikepenz.markdown.model.MarkdownPadding
import com.mikepenz.markdown.model.MarkdownTypography
import com.mikepenz.markdown.model.markdownAnimations
import com.mikepenz.markdown.model.markdownAnnotator
import com.mikepenz.markdown.model.markdownAnnotatorConfig
import com.mikepenz.markdown.model.markdownInlineContent
import com.mikepenz.markdown.model.markdownPadding
import com.mikepenz.markdown.model.rememberMarkdownState
import com.mikepenz.markdown.model.rememberStreamingMarkdownState
import com.mikepenz.markdown.utils.getUnescapedTextInNode
import kotlinx.coroutines.delay
import org.intellij.markdown.MarkdownElementTypes
import org.intellij.markdown.MarkdownTokenTypes
import org.intellij.markdown.ast.ASTNode
import org.intellij.markdown.ast.findChildOfType
import org.intellij.markdown.flavours.gfm.GFMElementTypes
import org.intellij.markdown.flavours.gfm.GFMElementTypes.HEADER
import org.intellij.markdown.flavours.gfm.GFMTokenTypes
import org.intellij.markdown.flavours.gfm.GFMTokenTypes.CELL

/** Tracks whether we are already inside a [SelectionContainer] so nested blocks never double-wrap. */
private val LocalInSelectionContainer = compositionLocalOf { false }

@Composable
fun MarkdownText(
    text: String,
    modifier: Modifier = Modifier,
    streaming: Boolean = false,
    onLink: ((String) -> Unit)? = null,
    /** A chat bubble: a short gap between paragraphs, tight lists, and each typed line kept as a line. */
    compact: Boolean = false,
    /** The body text in place of the chat's; with no colour set, it takes the surrounding content colour, as a Text does. */
    bodyStyle: TextStyle? = null,
    /** Enables text selection across prose and code blocks without blocking link/image taps or scroll. */
    selectable: Boolean = false,
    /** What a link shows in place of its words, by destination: a Nuphos object's chip (#6602). */
    chips: Map<String, InlineTextContent> = emptyMap(),
) {
    val fallbackHandler = LocalUriHandler.current
    val uriHandler = remember(onLink, fallbackHandler) {
        object : UriHandler {
            override fun openUri(uri: String) {
                if (ai.nuphos.android.model.ReplyFiles.isMarker(uri)) return
                if (onLink != null) onLink(uri) else fallbackHandler.openUri(uri)
            }
        }
    }
    val streamLatch = remember { mutableStateOf(streaming) }
    SideEffect {
        if (streaming) streamLatch.value = true
    }

    // A lone `~` stays a tilde (SingleTilde); each segment is its own document, so each is escaped on its own.
    val segments = remember(text) {
        splitMarkdownSegments(text).map { if (it is MarkdownSegment.Markdown) MarkdownSegment.Markdown(SingleTilde.escaped(it.text)) else it }
    }
    val spacing = if (compact) MarkdownSpacing.Bubble else MarkdownSpacing.Chat
    val documentModifier = modifier.fillMaxWidth()

    CompositionLocalProvider(LocalUriHandler provides uriHandler, LocalMarkdownStreaming provides streaming) {
        val body: @Composable () -> Unit = {
            if (segments.size == 1 && segments[0] is MarkdownSegment.Markdown) {
                val single = (segments[0] as MarkdownSegment.Markdown).text
                if (streamLatch.value) {
                    StreamingMarkdownDocument(single, documentModifier, compact, bodyStyle, chips)
                } else {
                    StaticMarkdownDocument(single, documentModifier, compact, bodyStyle, chips)
                }
            } else {
                Column(documentModifier, verticalArrangement = Arrangement.spacedBy(spacing.paragraph.dp)) {
                    segments.forEachIndexed { index, segment ->
                        when (segment) {
                            is MarkdownSegment.Markdown -> {
                                val useStreaming = streamLatch.value && index == segments.lastIndex
                                if (useStreaming) {
                                    StreamingMarkdownDocument(segment.text, Modifier.fillMaxWidth(), compact, bodyStyle, chips)
                                } else {
                                    StaticMarkdownDocument(segment.text, Modifier.fillMaxWidth(), compact, bodyStyle, chips)
                                }
                            }
                            is MarkdownSegment.Image -> NuphosMarkdownImage(
                                url = segment.url,
                                alt = segment.alt,
                                onLink = { uriHandler.openUri(it) },
                            )
                        }
                    }
                }
            }
        }
        if (selectable && !LocalInSelectionContainer.current) {
            SelectionContainer(Modifier.testTag("assistant-selectable")) {
                CompositionLocalProvider(LocalInSelectionContainer provides true) {
                    body()
                }
            }
        } else {
            body()
        }
    }
}

@Composable
private fun StreamingMarkdownDocument(text: String, modifier: Modifier, compact: Boolean, bodyStyle: TextStyle?, chips: Map<String, InlineTextContent>) {
    var generation by remember { mutableIntStateOf(0) }
    val latestText by rememberUpdatedState(text)
    key(generation) {
        val state = rememberStreamingMarkdownState()
        LaunchedEffect(state) {
            var applied = ""
            snapshotFlow { latestText }.collect { latest ->
                when (val update = markdownStreamUpdate(applied, latest)) {
                    MarkdownStreamUpdate.None -> Unit
                    is MarkdownStreamUpdate.Append -> {
                        state.append(update.chunk)
                        applied = latest
                    }
                    MarkdownStreamUpdate.Restart -> generation++
                }
            }
        }
        NuphosMarkdown(compact, bodyStyle, chips) {
            Markdown(
                streamingMarkdownState = state,
                modifier = modifier,
                colors = it.colors,
                typography = it.typography,
                padding = it.padding,
                imageTransformer = GatedImageTransformer,
                animations = it.animations,
                components = it.components,
                annotator = it.annotator,
                inlineContent = markdownInlineContent(chips),
            )
        }
    }
}

@Composable
private fun StaticMarkdownDocument(text: String, modifier: Modifier, compact: Boolean, bodyStyle: TextStyle?, chips: Map<String, InlineTextContent>) {
    val markdownState = rememberMarkdownState(text, retainState = true)
    NuphosMarkdown(compact, bodyStyle, chips) {
        Markdown(
            markdownState = markdownState,
            modifier = modifier,
            colors = it.colors,
            typography = it.typography,
            padding = it.padding,
            imageTransformer = GatedImageTransformer,
            animations = it.animations,
            components = it.components,
            annotator = it.annotator,
            inlineContent = markdownInlineContent(chips),
            loading = {},
        )
    }
}

private class MarkdownChrome(
    val colors: MarkdownColors,
    val typography: MarkdownTypography,
    val animations: MarkdownAnimations,
    val components: MarkdownComponents,
    val padding: MarkdownPadding,
    val annotator: MarkdownAnnotator,
)

@Composable
private fun NuphosMarkdown(compact: Boolean, bodyStyle: TextStyle?, chips: Map<String, InlineTextContent>, content: @Composable (MarkdownChrome) -> Unit) {
    // iOS AssistantMarkdown: body 17 with 4 pt between lines, every heading the body size in semibold.
    // The whole line height counts on the first and last line too, as iOS lays lines out, so an item or
    // paragraph is as tall as its lines.
    val body = bodyStyle ?: IosText.body.copy(
        lineHeight = (IosText.body.lineHeight.value + MARKDOWN_LINE_SPACING.value).sp,
        lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Proportional, LineHeightStyle.Trim.None),
    )
    val textColor = if (bodyStyle == null) MaterialTheme.colorScheme.onSurface else bodyStyle.color.takeOrElse { LocalContentColor.current }
    // iOS CodeBlockDefaults: 5% black in light appearance and 10% white in dark, over whatever it sits on.
    val dark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val codeShade = if (dark) Color.White.copy(alpha = 0.1f) else Color.Black.copy(alpha = 0.05f)
    val colors = markdownColor(text = textColor, codeBackground = codeShade, inlineCodeBackground = codeShade)
    // Links take the accent colour without an underline, as on iOS.
    val linkStyles = TextLinkStyles(style = SpanStyle(color = MaterialTheme.colorScheme.primary))
    val heading = body.copy(fontWeight = FontWeight.SemiBold, lineHeight = if (bodyStyle == null) IosText.body.lineHeight else body.lineHeight)
    val typography = markdownTypography(
        h1 = heading,
        h2 = heading,
        h3 = heading,
        h4 = heading,
        h5 = heading,
        h6 = heading,
        text = body,
        paragraph = body,
        ordered = body,
        bullet = body,
        list = body,
        quote = body.copy(fontStyle = FontStyle.Italic),
        code = body.copy(fontFamily = FontFamily.Monospace, fontSize = 13.sp, lineHeight = 18.sp),
        inlineCode = body.copy(fontFamily = FontFamily.Monospace, fontSize = (body.fontSize.value * INLINE_CODE_SCALE).sp),
        table = body,
        alertTitle = body.copy(fontWeight = FontWeight.Bold),
        textLink = linkStyles,
    )
    val animations = markdownAnimations(animateTextSize = { this })
    val spacing = if (compact) MarkdownSpacing.Bubble else MarkdownSpacing.Chat
    val gapped: (MarkdownComponent) -> MarkdownComponent = { inner ->
        { model -> Box(Modifier.padding(top = markdownGapBefore(model.node, model.content, spacing).dp)) { inner(model) } }
    }
    // How far above the baseline the middle of a capital sits, where list markers center.
    val capCenter = with(LocalDensity.current) { (body.fontSize.value * CAP_HEIGHT / 2).sp.toDp() }
    val components = markdownComponents(
        codeFence = gapped { model -> MarkdownCodeFence(model.content, model.node, model.typography.code) { code, language, style ->
            if (language == ai.nuphos.android.mexerica.chatui.UiBlock.FENCE) {
                ai.nuphos.android.mexerica.chatui.UiFence(code) { NuphosCodeBlock(code, language, style, codeShade, textColor) }
            } else NuphosCodeBlock(code, language, style, codeShade, textColor)
        } },
        codeBlock = gapped { model -> MarkdownCodeBlock(model.content, model.node, model.typography.code) { code, language, style ->
            NuphosCodeBlock(code, language, style, codeShade, textColor)
        } },
        heading1 = gapped(CurrentComponentsBridge.heading1),
        heading2 = gapped(CurrentComponentsBridge.heading2),
        heading3 = gapped(CurrentComponentsBridge.heading3),
        heading4 = gapped(CurrentComponentsBridge.heading4),
        heading5 = gapped(CurrentComponentsBridge.heading5),
        heading6 = gapped(CurrentComponentsBridge.heading6),
        setextHeading1 = gapped(CurrentComponentsBridge.setextHeading1),
        setextHeading2 = gapped(CurrentComponentsBridge.setextHeading2),
        blockQuote = gapped { model ->
            val raw = model.content.substring(model.node.startOffset, model.node.endOffset)
            val callout = shownCallout(raw)
            if (callout != null) {
                CalloutCard(callout, renderBody = { bodyText ->
                    MarkdownText(bodyText, compact = compact, bodyStyle = bodyStyle, chips = chips)
                })
            } else {
                CurrentComponentsBridge.blockQuote(model)
            }
        },
        paragraph = gapped(CurrentComponentsBridge.paragraph),
        orderedList = gapped { model -> NuphosList(model, ordered = true, spacing, capCenter, textColor) },
        unorderedList = gapped { model ->
            val raw = model.content.substring(model.node.startOffset, model.node.endOffset)
            val taskItems = shownTaskItems(raw)
            if (taskItems != null) {
                ReadOnlyTaskList(taskItems)
            } else {
                NuphosList(model, ordered = false, spacing, capCenter, textColor)
            }
        },
        horizontalRule = gapped(CurrentComponentsBridge.horizontalRule),
        checkbox = {
            val raw = it.content.substring(it.node.startOffset, it.node.endOffset)
            ReadOnlyTaskCheckbox(checked = raw.contains('x', ignoreCase = true))
        },
        table = gapped { NuphosMarkdownTable(it) },
    )
    // Each block sets its own gap above it (markdownGapBefore), so the renderer adds none of its own.
    val padding = markdownPadding(block = 0.dp, list = 0.dp, listItemTop = 0.dp, listItemBottom = spacing.list.dp, listIndent = 0.dp)
    // Markdown joins a single newline into a space; a chat post keeps the line the person typed.
    // A bare URL ends where bareUrlEnd says, not at the next ASCII space. A link with a chip is the chip.
    val unavailable = stringResource(R.string.mexerica_reply_file_unavailable)
    val annotator = remember(compact, linkStyles, chips.keys, unavailable) {
        markdownAnnotator(config = markdownAnnotatorConfig(eolAsNewLine = compact)) { content, child ->
            replyMarkerLabel(content, child)?.let { label ->
                append(label.ifBlank { unavailable })
                return@markdownAnnotator true
            }
            if (child.type == MarkdownElementTypes.INLINE_LINK) {
                val url = child.findChildOfType(MarkdownElementTypes.LINK_DESTINATION)?.getUnescapedTextInNode(content)
                if (url == null || url !in chips) return@markdownAnnotator false
                appendInlineContent(url, child.findChildOfType(MarkdownElementTypes.LINK_TEXT)?.getUnescapedTextInNode(content)?.trim('[', ']') ?: url)
                return@markdownAnnotator true
            }
            if (child.type != GFMTokenTypes.GFM_AUTOLINK || child.parent?.type == MarkdownElementTypes.LINK_TEXT) {
                return@markdownAnnotator false
            }
            val literal = child.getUnescapedTextInNode(content)
            val url = literal.take(bareUrlEnd(literal))
            if (url == literal) return@markdownAnnotator false
            withLink(LinkAnnotation.Url(url, linkStyles)) { append(url) }
            append(literal.drop(url.length))
            true
        }
    }
    content(MarkdownChrome(colors, typography, animations, components, padding, annotator))
}

/** iOS `Theme.Text` gives Markdown lines 4 pt of spacing on top of the text style's own line height. */
private val MARKDOWN_LINE_SPACING = 4.sp

/** iOS sets inline code in monospaced `.subheadline` (15) beside `.body` (17) text. */
private const val INLINE_CODE_SCALE = 15f / 17f

/**
 * The gaps iOS AssistantMarkdown sets between blocks, in dp: [paragraph] after a block, at least
 * [headingBefore] above a heading, and [list] between the items of a list.
 */
internal data class MarkdownSpacing(val paragraph: Int, val headingBefore: Int, val list: Int) {
    companion object {
        /** `AssistantMarkdown.theme`, an answer in a transcript. */
        val Chat = MarkdownSpacing(paragraph = 22, headingBefore = 24, list = 12)
        /** `AssistantMarkdown.bubbleTheme`, a message in a bubble. */
        val Bubble = MarkdownSpacing(paragraph = 8, headingBefore = 4, list = 4)
    }
}

private val HEADINGS = setOf(
    MarkdownElementTypes.ATX_1, MarkdownElementTypes.ATX_2, MarkdownElementTypes.ATX_3,
    MarkdownElementTypes.ATX_4, MarkdownElementTypes.ATX_5, MarkdownElementTypes.ATX_6,
    MarkdownElementTypes.SETEXT_1, MarkdownElementTypes.SETEXT_2,
)
private val LISTS = setOf(MarkdownElementTypes.ORDERED_LIST, MarkdownElementTypes.UNORDERED_LIST)
private val BLOCKS = HEADINGS + LISTS + setOf(
    MarkdownElementTypes.PARAGRAPH, MarkdownElementTypes.CODE_FENCE, MarkdownElementTypes.CODE_BLOCK,
    MarkdownElementTypes.BLOCK_QUOTE, MarkdownTokenTypes.HORIZONTAL_RULE, GFMElementTypes.TABLE,
)

/**
 * The gap above [node], in dp. None above the first block of the text or of a list item or quote;
 * a list nested in an item sits [MarkdownSpacing.list] below its text, and any other block
 * [MarkdownSpacing.paragraph] below the one before it, or [MarkdownSpacing.headingBefore] when it is a
 * heading and that is larger. [content] is the whole text, which tells whether a top-level block is the
 * first: a streamed block has no parent to ask.
 */
internal fun markdownGapBefore(node: ASTNode, content: String, spacing: MarkdownSpacing): Int {
    val parent = node.parent
    if (parent != null && parent.type in setOf(MarkdownElementTypes.LIST_ITEM, MarkdownElementTypes.BLOCK_QUOTE)) {
        if (parent.children.takeWhile { it !== node }.none { it.type in BLOCKS }) return 0
        if (node.type in LISTS) return spacing.list
    } else if (content.take(node.startOffset).isBlank()) {
        return 0
    }
    return if (node.type in HEADINGS) maxOf(spacing.paragraph, spacing.headingBefore) else spacing.paragraph
}

/**
 * A list laid out as iOS MarkdownView lays it out: each level indents 24, the marker drawn in a 16 wide
 * column 8 before the text, centered on the first line. Bullets are a 6 dot (a ring one level down, a
 * square below that) and numbers up to 50 a filled circle with the number cut out of it; past that the
 * number is written. Items are [MarkdownSpacing.list] apart, with no gap after the last.
 */
@Composable
private fun NuphosList(model: MarkdownComponentModel, ordered: Boolean, spacing: MarkdownSpacing, capCenter: Dp, color: Color) {
    val depth = model.listDepth
    Box(Modifier.trimBottom(spacing.list.dp)) {
        MarkdownListItems(
            model.content, model.node, depth,
            // The marker's center sits half a cap height above the first line's baseline, as on iOS.
            markerModifier = { Modifier.width(LIST_INDENT).alignBy(FirstBaseline) },
            listModifier = { Modifier.alignBy(FirstBaseline) },
        ) { index, listNumber, _ ->
            Box(Modifier.size(LIST_MARKER).baselineBelowCenter(capCenter), contentAlignment = Alignment.Center) {
                if (ordered) NumberMarker(listNumber + index, color) else BulletMarker(depth, color)
            }
        }
    }
}

/** Gives the content a first baseline [offset] below its center. */
private fun Modifier.baselineBelowCenter(offset: Dp) = layout { measurable, constraints ->
    val placeable = measurable.measure(constraints)
    layout(placeable.width, placeable.height, mapOf(FirstBaseline to placeable.height / 2 + offset.roundToPx())) { placeable.place(0, 0) }
}

/** Roboto's cap height, as a share of the font size. */
private const val CAP_HEIGHT = 0.71f

private val LIST_INDENT = 24.dp
private val LIST_MARKER = 16.dp

/** The highest number drawn as a circle; iOS has an SF Symbol for each number up to it. */
internal const val LAST_CIRCLED_NUMBER = 50

@Composable
private fun NumberMarker(number: Int, color: Color) {
    if (number !in 0..LAST_CIRCLED_NUMBER) {
        Text("$number.", style = IosText.footnote.copy(fontFeatureSettings = "tnum"), color = color,
            maxLines = 1, softWrap = false, modifier = Modifier.wrapContentWidth(Alignment.End, unbounded = true))
        return
    }
    val measurer = rememberTextMeasurer()
    val digits = with(LocalDensity.current) { NUMBER_DIGITS.toSp() }
    Canvas(Modifier.size(LIST_MARKER).graphicsLayer(compositingStrategy = CompositingStrategy.Offscreen)
        .semantics { contentDescription = "$number." }) {
        drawCircle(color)
        val label = measurer.measure("$number", TextStyle(fontSize = digits, fontWeight = FontWeight.Bold, fontFeatureSettings = "tnum"))
        drawText(label, topLeft = Offset((size.width - label.size.width) / 2, (size.height - label.size.height) / 2), blendMode = BlendMode.Clear)
    }
}

/** The number inside a 16 circle, sized like the SF Symbol's. */
private val NUMBER_DIGITS = 10.dp

@Composable
private fun BulletMarker(depth: Int, color: Color) {
    Canvas(Modifier.size(6.dp)) {
        when (depth) {
            0 -> drawCircle(color)
            1 -> drawCircle(color, radius = size.minDimension / 2 - 0.5.dp.toPx(), style = Stroke(1.dp.toPx()))
            else -> drawRect(color)
        }
    }
}

/** Lays the content out as measured but reports it [amount] shorter, dropping the last item's gap. */
private fun Modifier.trimBottom(amount: Dp) = layout { measurable, constraints ->
    val placeable = measurable.measure(constraints)
    layout(placeable.width, (placeable.height - amount.roundToPx()).coerceAtLeast(0)) { placeable.place(0, 0) }
}

@Composable
private fun NuphosCodeBlock(code: String, language: String?, style: TextStyle, codeShade: Color, textColor: Color) {
    if (ai.nuphos.android.mexerica.MexericaVisualize.runs(language, code) && !LocalMarkdownStreaming.current) {
        DisableSelection {
            VisualizeBlock(code) { CodeBlockBody(code, language, style, codeShade, textColor) }
        }
    } else {
        CodeBlockBody(code, language, style, codeShade, textColor)
    }
}

/**
 * Code block aligned with iOS MarkdownView `CodeView`: 8dp continuous corners (`NuphosShapes.extraSmall`),
 * translucent shaded body (`5%` black light / `10%` white dark) with the same layer stacked on the header
 * bar (no outer border or divider), monospace 13sp/18sp code with horizontal scroll, and Copy button with
 * 1.5s checkmark confirmation.
 */
@Composable
private fun CodeBlockBody(code: String, language: String?, style: TextStyle, codeShade: Color, textColor: Color) {
    val context = LocalContext.current
    val copyLabel = stringResource(R.string.markdown_copy_code)
    val copiedState = stringResource(R.string.markdown_code_copied)
    var copyToken by remember(code) { mutableIntStateOf(0) }
    var copied by remember(code) { mutableStateOf(false) }
    LaunchedEffect(copyToken) {
        if (copyToken == 0) return@LaunchedEffect
        copied = true
        delay(CODE_COPY_FEEDBACK_MS)
        copied = false
    }
    val headerLabel = language?.trim()?.takeIf { it.isNotEmpty() }?.uppercase() ?: "</>"
    Surface(
        shape = MaterialTheme.shapes.extraSmall,
        color = codeShade,
        modifier = Modifier.fillMaxWidth().testTag("markdown-code-block"),
    ) {
        Column(Modifier.fillMaxWidth()) {
            DisableSelection {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(codeShade)
                        .padding(start = 12.dp, end = 4.dp, top = 2.dp, bottom = 2.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = headerLabel,
                        style = IosText.footnote.copy(fontFamily = FontFamily.Monospace),
                        color = LocalMuted.current,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    IconButton(
                        onClick = {
                            val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                            clipboard.setPrimaryClip(ClipData.newPlainText(headerLabel, code))
                            copyToken++
                        },
                        modifier = Modifier
                            .size(36.dp)
                            .semantics {
                                if (copied) stateDescription = copiedState
                            }
                            .testTag("code-block-copy"),
                    ) {
                        Icon(
                            painter = painterResource(if (copied) R.drawable.failed_turn_check else R.drawable.failed_turn_copy),
                            contentDescription = copyLabel,
                            modifier = Modifier.size(15.dp),
                            tint = if (copied) IosColor.success else LocalMuted.current,
                        )
                    }
                }
            }
            val codeText: @Composable () -> Unit = {
                Text(
                    text = code.trimEnd('\n'),
                    style = style,
                    color = textColor,
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState())
                        .padding(12.dp),
                )
            }
            if (LocalInSelectionContainer.current) codeText() else SelectionContainer { codeText() }
        }
    }
}

/** Matches iOS `CodeView.copyFeedbackDuration = 1.5`. */
private const val CODE_COPY_FEEDBACK_MS = 1_500L

/**
 * Inline or standalone HTTPS Markdown / `<img>` image matching iOS `MarkdownImage`
 * (`AssistantMarkdown.swift:144-180`): 12dp rounded corners, 1dp bubble border, max height 260dp
 * scaled to fit, 195x130dp bubble loading placeholder, tappable URL link on error, and full-screen
 * zoomable preview on tap.
 */
@Composable
private fun NuphosMarkdownImage(url: String, alt: String, onLink: (String) -> Unit) {
    if (ExternalImageApprovals.loads(url)) {
        LoadedMarkdownImage(url, alt, onLink)
    } else {
        DisableSelection { ExternalImageCard(url) { ExternalImageApprovals.approve(url) } }
    }
}

@Composable
private fun LoadedMarkdownImage(url: String, alt: String, onLink: (String) -> Unit) {
    var previewing by remember(url) { mutableStateOf(false) }
    val context = LocalContext.current
    val request = remember(url, context) { messageImageRequest(context, url) }
    val painter = rememberAsyncImagePainter(model = request)
    val state by painter.state.collectAsState()
    val shape = RoundedCornerShape(MARKDOWN_IMAGE_RADIUS)
    val label = alt.ifBlank { stringResource(R.string.markdown_image_alt) }

    DisableSelection {
        // A channel bubble asks for intrinsic width. Keep every image state measurable without
        // subcomposition: width and size express preferred dimensions clamped by the parent.
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterStart) {
            when (state) {
                is AsyncImagePainter.State.Success -> {
                    val intrinsic = painter.intrinsicSize
                    val ratio = if (intrinsic.isSpecified && intrinsic.width > 0f && intrinsic.height > 0f) {
                        intrinsic.width / intrinsic.height
                    } else {
                        16f / 9f
                    }
                    Image(
                        painter = painter,
                        contentDescription = label,
                        contentScale = ContentScale.Fit,
                        modifier = Modifier
                            .width(MARKDOWN_IMAGE_MAX_HEIGHT * ratio)
                            .aspectRatio(ratio)
                            .clip(shape)
                            .border(1.dp, MaterialTheme.colorScheme.surfaceVariant, shape)
                            .clickable(role = Role.Image) { previewing = true }
                            .testTag("markdown-image"),
                    )
                }
                is AsyncImagePainter.State.Error -> {
                    Text(
                        text = url,
                        style = IosText.body.copy(color = MaterialTheme.colorScheme.primary),
                        modifier = Modifier
                            .clickable(role = Role.Button) { onLink(url) }
                            .testTag("markdown-image-error"),
                    )
                }
                else -> {
                    Box(
                        modifier = Modifier
                            .size(MARKDOWN_IMAGE_PLACEHOLDER_WIDTH, MARKDOWN_IMAGE_PLACEHOLDER_HEIGHT)
                            .clip(shape)
                            .background(MaterialTheme.colorScheme.surfaceVariant)
                            .testTag("markdown-image-loading"),
                    )
                }
            }
        }
    }

    if (previewing) {
        MarkdownImagePreviewDialog(url = url, alt = label, onDismiss = { previewing = false })
    }
}

/** Matches iOS `MarkdownImage`: `side = 260`, `cornerRadius = 12`, placeholder `side * 0.75` x `side / 2`. */
private val MARKDOWN_IMAGE_MAX_HEIGHT = 260.dp
private val MARKDOWN_IMAGE_PLACEHOLDER_WIDTH = 195.dp
private val MARKDOWN_IMAGE_PLACEHOLDER_HEIGHT = 130.dp
private val MARKDOWN_IMAGE_RADIUS = 12.dp

@Composable
private fun MarkdownImagePreviewDialog(url: String, alt: String, onDismiss: () -> Unit) {
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        val view = LocalView.current
        DisposableEffect(view) {
            (view.parent as? DialogWindowProvider)?.window?.let { window ->
                WindowCompat.getInsetsController(window, view).apply {
                    isAppearanceLightStatusBars = false
                    isAppearanceLightNavigationBars = false
                }
            }
            onDispose {}
        }
        val context = LocalContext.current
        val request = remember(url, context) { messageImageRequest(context, url) }
        val painter = rememberAsyncImagePainter(model = request)
        val state by painter.state.collectAsState()
        var scale by remember(url) { mutableFloatStateOf(1f) }
        var offset by remember(url) { mutableStateOf(Offset.Zero) }
        var containerSize by remember { mutableStateOf(IntSize.Zero) }
        fun bounded(candidate: Offset, zoom: Float): Offset {
            val maxX = (containerSize.width * (zoom - 1f) / 2f).coerceAtLeast(0f)
            val maxY = (containerSize.height * (zoom - 1f) / 2f).coerceAtLeast(0f)
            return Offset(candidate.x.coerceIn(-maxX, maxX), candidate.y.coerceIn(-maxY, maxY))
        }
        val transform = rememberTransformableState { zoom, pan, _ ->
            scale = (scale * zoom).coerceIn(1f, 4f)
            offset = if (scale <= 1.01f) Offset.Zero else bounded(offset + pan, scale)
        }
        Column(
            Modifier
                .fillMaxSize()
                .background(Color.Black)
                .safeDrawingPadding()
                .testTag("markdown-image-preview"),
        ) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = onDismiss, modifier = Modifier.testTag("markdown-image-preview-close")) {
                    Text(stringResource(R.string.chat_image_close), color = Color.White)
                }
                Spacer(Modifier.weight(1f))
                TextButton(onClick = { scale = 1f; offset = Offset.Zero }) {
                    Text(stringResource(R.string.chat_image_reset_zoom), color = Color.White)
                }
            }
            Box(
                Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .clipToBounds()
                    .onSizeChanged { containerSize = it }
                    .transformable(transform, canPan = { scale > 1.01f })
                    .pointerInput(url) {
                        detectTapGestures(onDoubleTap = {
                            scale = if (scale > 1.01f) 1f else 2f
                            offset = Offset.Zero
                        })
                    },
                contentAlignment = Alignment.Center,
            ) {
                when (state) {
                    is AsyncImagePainter.State.Success -> Image(
                        painter = painter,
                        contentDescription = alt,
                        contentScale = ContentScale.Fit,
                        modifier = Modifier
                            .fillMaxSize()
                            .graphicsLayer {
                                scaleX = scale
                                scaleY = scale
                                translationX = offset.x
                                translationY = offset.y
                            },
                    )
                    is AsyncImagePainter.State.Error -> Text(stringResource(R.string.chat_image_unavailable), color = Color.White)
                    else -> Text(stringResource(R.string.chat_image_loading), color = Color.White)
                }
            }
        }
    }
}

@Composable
private fun NuphosMarkdownTable(model: MarkdownComponentModel) {
    val dimens = LocalMarkdownDimens.current
    val columns = model.node.findChildOfType(HEADER)?.children?.count { it.type == CELL } ?: 0
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val availableWidth = maxWidth
        Column {
            if (columns * dimens.tableCellWidth > availableWidth) {
                DisableSelection {
                    Text(
                        stringResource(R.string.shell_table_swipe_hint),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(bottom = 4.dp),
                    )
                }
            }
            MarkdownTable(
                content = model.content,
                node = model.node,
                style = model.typography.table,
                headerBlock = { content, node, width, style ->
                    MarkdownTableHeader(content, node, width, style, maxLines = Int.MAX_VALUE, overflow = TextOverflow.Clip)
                },
                rowBlock = { content, node, width, style ->
                    MarkdownTableRow(content, node, width, style, maxLines = Int.MAX_VALUE, overflow = TextOverflow.Clip)
                },
            )
        }
    }
}

private val TABLE_DELIMITER = Regex("""^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$""")

/**
 * Whether [markdown] has a GFM table: a row with a pipe followed by a delimiter row such as `| --- | :-: |`.
 * The table renderer is built on a subcomposed layout, so a container that sizes itself with intrinsic
 * measurements must not hold one.
 */
internal fun containsMarkdownTable(markdown: String): Boolean {
    val lines = markdown.lines()
    return lines.indices.drop(1).any { '|' in lines[it] && TABLE_DELIMITER.matches(lines[it]) && '|' in lines[it - 1] }
}

/**
 * GFM ends a bare URL only at ASCII whitespace, so the full-width punctuation right after it in CJK
 * prose — `…/pull/2595（Fixes #2594）` — and the word after that become part of the link. A bare URL
 * ends at its first non-ASCII punctuation or space instead; CJK letters in a path still belong to it.
 */
internal fun bareUrlEnd(literal: String): Int =
    literal.indexOfFirst { it.code > 0x7F && it.category.code[0] in "PZ" }.takeIf { it >= 0 } ?: literal.length

private val MARKDOWN_IMAGE_PATTERN = """!\[([^\]\n]*)\]\((https://[^\s()]+)\)"""
private val IMAGE_TOKEN = Regex("""\[$MARKDOWN_IMAGE_PATTERN\]\([^)\s]*\)|$MARKDOWN_IMAGE_PATTERN|<img\b[^>\n]*>""", RegexOption.IGNORE_CASE)
private val MARKDOWN_IMAGE_PARTS = Regex(MARKDOWN_IMAGE_PATTERN, RegexOption.IGNORE_CASE)
private val IMG_SOURCE = Regex("""\bsrc\s*=\s*["'](https://[^"'\s]+)["']""", RegexOption.IGNORE_CASE)
private val IMG_ALT = Regex("""\balt\s*=\s*(?:"([^"\n]*)"|'([^'\n]*)')""", RegexOption.IGNORE_CASE)
private val CODE_SPAN = Regex("""(`+).+?\1""")
private val FENCE_RUN = Regex("""^(`{3,}|~{3,})""")

/** Mirrors iOS `MarkdownImages.Segment` (#6426). */
internal sealed class MarkdownSegment {
    data class Markdown(val text: String) : MarkdownSegment()
    data class Image(val url: String, val alt: String) : MarkdownSegment()
}

private sealed class LinePiece {
    data class Text(val value: String) : LinePiece()
    data class Image(val url: String, val alt: String) : LinePiece()
}

/**
 * Splits [text] around HTTPS Markdown images, linked images, and `<img src="https://…">` tags,
 * matching iOS `MarkdownImages.segments` (#6426). Table images keep their alt text in the cell and
 * render immediately after the table; fenced code, indented code, inline code, and non-https sources
 * stay untouched.
 */
internal fun splitMarkdownSegments(text: String): List<MarkdownSegment> {
    if (!text.contains("![") && !text.contains("<img", ignoreCase = true)) {
        return listOf(MarkdownSegment.Markdown(text))
    }
    val segments = mutableListOf<MarkdownSegment>()
    val lines = mutableListOf<String>()
    val tableImages = mutableListOf<MarkdownSegment.Image>()
    var fence: String? = null

    fun flush() {
        val trimmedLines = lines.dropWhile { it.isBlank() }.dropLastWhile { it.isBlank() }
        val md = trimmedLines.joinToString("\n")
        if (md.isNotBlank()) segments += MarkdownSegment.Markdown(md)
        lines.clear()
    }

    fun endTable() {
        if (tableImages.isEmpty()) return
        flush()
        segments += tableImages
        tableImages.clear()
    }

    for (line in text.split("\n")) {
        val trimmed = line.trimStart(' ')
        val shallow = line.length - trimmed.length < 4
        if (fence != null || !trimmed.startsWith("|")) endTable()
        val run = if (shallow) FENCE_RUN.find(trimmed)?.value else null
        val open = fence
        when {
            open != null -> {
                if (run != null && run[0] == open[0] && run.length >= open.length && trimmed.trimEnd() == run) {
                    fence = null
                }
                lines += line
            }
            run != null -> {
                fence = run
                lines += line
            }
            shallow -> {
                val pieces = splitImageLine(line)
                if (pieces == null) {
                    lines += line
                } else if (trimmed.startsWith("|")) {
                    // Keep alt text inside the table cell and show the images right after the table, as on iOS.
                    lines += pieces.joinToString(" ") { piece ->
                        when (piece) {
                            is LinePiece.Text -> piece.value
                            is LinePiece.Image -> {
                                tableImages += MarkdownSegment.Image(piece.url, piece.alt)
                                piece.alt
                            }
                        }
                    }
                } else {
                    for (piece in pieces) {
                        when (piece) {
                            is LinePiece.Text -> lines += piece.value
                            is LinePiece.Image -> {
                                flush()
                                segments += MarkdownSegment.Image(piece.url, piece.alt)
                            }
                        }
                    }
                }
            }
            else -> lines += line
        }
    }
    endTable()
    flush()
    return segments.ifEmpty { listOf(MarkdownSegment.Markdown(text)) }
}

private fun splitImageLine(line: String): List<LinePiece>? {
    val codeRanges = CODE_SPAN.findAll(line).map { it.range }.toList()
    val pieces = mutableListOf<LinePiece>()
    var cursor = 0
    for (match in IMAGE_TOKEN.findAll(line)) {
        if (codeRanges.any { it.first <= match.range.last && match.range.first <= it.last }) continue
        val parsed = parseImageToken(match.value) ?: continue
        val before = line.substring(cursor, match.range.first).trim()
        if (before.isNotEmpty()) pieces += LinePiece.Text(before)
        pieces += parsed
        cursor = match.range.last + 1
    }
    if (pieces.isEmpty()) return null
    val after = line.substring(cursor).trim()
    if (after.isNotEmpty()) pieces += LinePiece.Text(after)
    return pieces
}

private fun parseImageToken(token: String): LinePiece.Image? {
    if (token.startsWith("<")) {
        val src = IMG_SOURCE.find(token)?.groupValues?.get(1)?.replace("&amp;", "&") ?: return null
        val altMatch = IMG_ALT.find(token)
        val alt = altMatch?.groupValues?.get(1)?.takeIf { it.isNotEmpty() }
            ?: altMatch?.groupValues?.get(2).orEmpty()
        return LinePiece.Image(src, alt)
    }
    val parts = MARKDOWN_IMAGE_PARTS.find(token) ?: return null
    val alt = parts.groupValues[1]
    val src = parts.groupValues[2].replace("&amp;", "&")
    return LinePiece.Image(src, alt)
}

internal sealed class MarkdownStreamUpdate {
    data object None : MarkdownStreamUpdate()
    data class Append(val chunk: String) : MarkdownStreamUpdate()
    data object Restart : MarkdownStreamUpdate()
}

internal fun markdownStreamUpdate(applied: String, latest: String): MarkdownStreamUpdate = when {
    latest == applied -> MarkdownStreamUpdate.None
    latest.startsWith(applied) -> MarkdownStreamUpdate.Append(latest.substring(applied.length))
    else -> MarkdownStreamUpdate.Restart
}

/**
 * A file citation (`![caption](https://nuphos.ai/_reply-images/<id>)`), a link to one (inline or by
 * reference) or the bare address, in the middle of the text: its caption as plain text (empty when it
 * has none), with no link to the marker's host. Null for anything else.
 */
internal fun replyMarkerLabel(content: String, node: ASTNode): String? {
    fun text(n: ASTNode) = content.substring(n.startOffset, n.endOffset)
    fun marker(raw: String?) = raw != null && ai.nuphos.android.model.ReplyFiles.isMarker(raw.trim().removePrefix("<").removeSuffix(">"))
    fun caption(n: ASTNode?) = n?.let(::text)?.removePrefix("[")?.removeSuffix("]")?.trim()?.let(SingleTilde::unescaped).orEmpty()
    if (node.type == MarkdownElementTypes.AUTOLINK || node.type == GFMTokenTypes.GFM_AUTOLINK) {
        val inLink = node.parent?.type in setOf(MarkdownElementTypes.LINK_TEXT, MarkdownElementTypes.LINK_DESTINATION,
            MarkdownElementTypes.LINK_LABEL, MarkdownElementTypes.INLINE_LINK, MarkdownElementTypes.AUTOLINK)
        return if (!inLink && marker(text(node))) "" else null
    }
    val linkTypes = setOf(MarkdownElementTypes.INLINE_LINK, MarkdownElementTypes.FULL_REFERENCE_LINK, MarkdownElementTypes.SHORT_REFERENCE_LINK)
    val link = when (node.type) {
        MarkdownElementTypes.IMAGE -> node.children.firstOrNull { it.type in linkTypes }
        in linkTypes -> node
        else -> null
    } ?: return null
    fun destinationOf(n: ASTNode) = n.children.firstOrNull {
        it.type == MarkdownElementTypes.LINK_DESTINATION || it.type == MarkdownElementTypes.AUTOLINK
    }?.let(::text)
    if (link.type == MarkdownElementTypes.INLINE_LINK) {
        return if (marker(destinationOf(link))) caption(link.children.firstOrNull { it.type == MarkdownElementTypes.LINK_TEXT }) else null
    }
    val label = link.children.firstOrNull { it.type == MarkdownElementTypes.LINK_LABEL } ?: return null
    fun key(n: ASTNode) = caption(n).lowercase().replace(Regex("""\s+"""), " ")
    var root = node
    while (true) root = root.parent ?: break
    fun definitions(n: ASTNode): Sequence<ASTNode> =
        if (n.type == MarkdownElementTypes.LINK_DEFINITION) sequenceOf(n) else n.children.asSequence().flatMap(::definitions)
    // The renderer keeps the last definition of a label, so this does too.
    val definition = definitions(root).lastOrNull { d ->
        d.children.firstOrNull { it.type == MarkdownElementTypes.LINK_LABEL }?.let(::key) == key(label)
    } ?: return null
    if (!marker(destinationOf(definition))) return null
    return caption(link.children.firstOrNull { it.type == MarkdownElementTypes.LINK_TEXT } ?: label)
}

/**
 * The renderer's GFM parser strikes text between two single `~`, so `~/a and~/b` lost its tildes and drew
 * `/a and` struck through. Only `~~` means strikethrough here, as on Desktop (#7810) and iOS
 * `SingleTilde` (#7815): each lone `~` gets a backslash before it is parsed. Text the parser takes
 * literally keeps its tildes as written, since a backslash would show there: fenced and indented code,
 * code spans, `<scheme:…>` autolinks and bare URLs.
 */
internal object SingleTilde {
    fun escaped(markdown: String): String =
        if ('~' !in markdown) markdown else SingleTildeEscaper(markdown).run()

    /** Undoes [escaped] in a line shown as plain text, where the backslash would show; a code span was never escaped. */
    fun unescaped(line: String): String = CODE_SPAN_OR_ESCAPED_TILDE.replace(line) { if (it.value == "\\~") "~" else it.value }

    private val CODE_SPAN_OR_ESCAPED_TILDE = Regex("""(?<!`)(`+)(?!`).+?(?<!`)\1(?!`)|\\~""")
}

/** A checklist's items and a callout's title are cut from the escaped text and shown as plain text. */
internal fun shownTaskItems(rawList: String) =
    parseTaskListBlock(rawList)?.map { it.copy(text = SingleTilde.unescaped(it.text)) }

internal fun shownCallout(rawBlockQuote: String) =
    parseCalloutBlockQuote(rawBlockQuote)?.let { it.copy(title = it.title?.let(SingleTilde::unescaped)) }

private class SingleTildeEscaper(private val text: String) {
    private val output = StringBuilder(text.length + 8)

    /** The open fence's character and length, while inside one: a fence closes only at a run of the same character at least as long. */
    private var fence: Pair<Char, Int>? = null
    private var inIndentedCode = false
    private var previousLineBlank = true

    /** Inside a list, an indented line continues an item rather than opening a code block. */
    private var inList = false

    fun run(): String {
        var index = 0
        while (index < text.length) {
            val end = lineEnd(index)
            if (takesVerbatim(index, end)) {
                val next = minOf(end + 1, text.length)
                output.append(text, index, next)
                index = next
            } else {
                index = escapeInline(index)
            }
        }
        return output.toString()
    }

    // Blocks

    /** Whether the line is code, copied as written. Updates the block state. */
    private fun takesVerbatim(start: Int, end: Int): Boolean {
        val blank = isBlank(start, end)
        try {
            val open = fence
            if (open != null) {
                if (closes(open, start, end)) fence = null
                return true
            }
            fenceOpening(start, end)?.let {
                fence = it
                inIndentedCode = false
                return true
            }
            val indent = indentWidth(start, end)
            if (inIndentedCode) {
                if (blank || indent >= 4) return true
                inIndentedCode = false
            } else if (!blank && indent >= 4 && previousLineBlank && !inList) {
                inIndentedCode = true
                return true
            }
            if (!blank) {
                if (markerEnd(contentStart(start, end, skippingMarkers = false), end) != null) {
                    inList = true
                } else if (previousLineBlank && indent < 2) {
                    inList = false
                }
            }
            return false
        } finally {
            previousLineBlank = blank
        }
    }

    /** A run of three or more backticks or tildes after the line's indentation and container markers; a backtick fence's info string holds no backtick. */
    private fun fenceOpening(start: Int, end: Int): Pair<Char, Int>? {
        val at = contentStart(start, end, skippingMarkers = true)
        if (at >= end || (text[at] != '`' && text[at] != '~')) return null
        val mark = text[at]
        val runEnd = runEnd(at, end)
        if (runEnd - at < 3) return null
        if (mark == '`' && text.indexOf('`', runEnd).let { it in runEnd until end }) return null
        return mark to (runEnd - at)
    }

    private fun closes(open: Pair<Char, Int>, start: Int, end: Int): Boolean {
        val at = contentStart(start, end, skippingMarkers = false)
        if (at >= end || text[at] != open.first) return false
        val runEnd = runEnd(at, end)
        return runEnd - at >= open.second && isBlank(runEnd, end)
    }

    /** The offset past the line's indentation and quote markers, and past list markers too when [skippingMarkers]. */
    private fun contentStart(start: Int, end: Int, skippingMarkers: Boolean): Int {
        var index = start
        while (index < end) {
            val marker = if (skippingMarkers) markerEnd(index, end) else null
            index = when {
                text[index] == ' ' || text[index] == '\t' || text[index] == '>' -> index + 1
                marker != null -> marker
                else -> return index
            }
        }
        return index
    }

    /** The end of a bullet (`-`, `*`, `+`) or ordinal (`1.`, `1)`) at [index] followed by a space, or null when none starts there. */
    private fun markerEnd(index: Int, limit: Int): Int? {
        if (index >= limit) return null
        var end = index
        if (text[index] == '-' || text[index] == '*' || text[index] == '+') {
            end++
        } else {
            while (end < limit && text[end] in '0'..'9') end++
            if (end == index || end >= limit || (text[end] != '.' && text[end] != ')')) return null
            end++
        }
        return end.takeIf { it < limit && (text[it] == ' ' || text[it] == '\t') }
    }

    private fun indentWidth(start: Int, end: Int): Int {
        var width = 0
        for (index in start until end) {
            when (text[index]) {
                ' ' -> width++
                '\t' -> width += 4 - width % 4
                else -> return width
            }
        }
        return width
    }

    private fun isBlank(start: Int, end: Int) = (start until end).all { isSpace(text[it]) }

    // Inline

    /** Copies from [start] through the end of its line, escaping each lone `~`, and returns where the next line starts. A code span may carry the copy past a line break. */
    private fun escapeInline(start: Int): Int {
        var index = start
        while (index < text.length) {
            val char = text[index]
            var end = index + 1
            when (char) {
                '\n' -> {
                    output.append(char)
                    return end
                }
                // An escape pair, `\~` among them, stays as written.
                '\\' -> if (end < text.length && text[end] != '\n') end++
                '`' -> end = codeSpanEnd(index)
                '<' -> end = autolinkEnd(index) ?: end
                'h', 'H', 'w', 'W', 'f', 'F' -> end = bareUrlRunEnd(index) ?: end
                '~' -> {
                    end = runEnd(index, text.length)
                    if (end - index == 1) output.append('\\')
                }
            }
            output.append(text, index, end)
            index = end
        }
        return index
    }

    /** The end of the code span a backtick run at [index] opens: the next run of the same length within the paragraph. Unmatched, the run is literal backticks and ends where it does. */
    private fun codeSpanEnd(index: Int): Int {
        val opener = runEnd(index, text.length)
        var at = opener
        while (at < text.length) {
            when {
                text[at] == '\n' -> {
                    val next = lineEnd(at + 1)
                    if (at + 1 >= text.length || isBlank(at + 1, next) || fenceOpening(at + 1, next) != null) break
                    at++
                }
                text[at] == '`' -> {
                    val end = runEnd(at, text.length)
                    if (end - at == opener - index) return end
                    at = end
                }
                else -> at++
            }
        }
        return opener
    }

    /** The end of a `<scheme:…>` autolink at [index], inside which a backslash is not an escape. */
    private fun autolinkEnd(index: Int): Int? {
        var at = index + 1
        while (at < text.length && text[at].let { it in 'a'..'z' || it in 'A'..'Z' || it in '0'..'9' || it == '+' || it == '.' || it == '-' }) at++
        if (at - index - 1 < 2 || at >= text.length || text[at] != ':') return null
        while (at < text.length && text[at] != '>') {
            if (text[at] == '<' || isSpace(text[at]) || text[at] == '\n') return null
            at++
        }
        return if (at < text.length) at + 1 else null
    }

    /**
     * The end of a bare `http://`, `https://`, `ftp://` or `www.` URL at [index], which GFM links up to the next
     * space; a backslash in it would stay in the link. A scheme URL links after anything but an ASCII letter, and
     * a `www.` URL only after a space, a line start or `*_~(`.
     */
    private fun bareUrlRunEnd(index: Int): Int? {
        val before = text.getOrNull(index - 1)
        val rest = text.substring(index, minOf(index + 8, text.length)).lowercase()
        when {
            rest.startsWith("http://") || rest.startsWith("https://") || rest.startsWith("ftp://") ->
                if (before != null && (before in 'a'..'z' || before in 'A'..'Z')) return null
            rest.startsWith("www.") ->
                if (before != null && !(isSpace(before) || before == '\n' || before in "*_~(")) return null
            else -> return null
        }
        var at = index
        while (at < text.length && !isSpace(text[at]) && text[at] != '\n' && text[at] != '<') at++
        return at
    }

    // Scanning

    private fun lineEnd(start: Int): Int = text.indexOf('\n', start).let { if (it < 0) text.length else it }

    private fun runEnd(start: Int, limit: Int): Int {
        var at = start
        while (at < limit && text[at] == text[start]) at++
        return at
    }

    private fun isSpace(char: Char) = char == ' ' || char == '\t' || char == '\r'
}
