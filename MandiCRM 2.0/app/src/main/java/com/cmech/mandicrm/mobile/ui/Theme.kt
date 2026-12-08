package com.cmech.mandicrm.mobile.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ReceiptLong
import androidx.compose.material.icons.filled.AddCircleOutline
import androidx.compose.material.icons.filled.Assessment
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Clear
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Sync
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Clean, balanced APMC / MandiCRM palette.
 */
object MandiColors {
    val Bg = Color(0xFFF3F6FB)
    val Card = Color(0xFFFFFFFF)
    val CardMuted = Color(0xFFF8FAFC)
    val Primary = Color(0xFF28589C)      // Comfortable Slate-Cobalt Blue
    val PrimaryMid = Color(0xFF3E72BD)
    val PrimarySoft = Color(0xFFE6EFFC)
    val Emerald = Color(0xFF198762)      // Comfortable Sage-Emerald Green
    val EmeraldBright = Color(0xFF2FA87E)
    val EmeraldSoft = Color(0xFFDDF5EB)
    val Amber = Color(0xFFD97706)        // Khata / Shillak / Draft
    val AmberBright = Color(0xFFF59E0B)
    val AmberSoft = Color(0xFFFEF3C7)
    val Violet = Color(0xFF6D28D9)
    val VioletSoft = Color(0xFFEDE9FE)
    val Danger = Color(0xFFDC2626)
    val DangerSoft = Color(0xFFFEE2E2)
    val Text = Color(0xFF0F172A)
    val TextSub = Color(0xFF475569)
    val Border = Color(0xFFCBD5E1)
    val Divider = Color(0xFFE2E8F0)
    val KeypadBg = Color(0xFFF8FAFC)
}

/** Tabular numerals text style so live weights, rates, and rupee totals never jitter. */
fun tabularStyle(base: TextStyle = TextStyle.Default): TextStyle =
    base.copy(fontFeatureSettings = "tnum")

val MandiTypography = Typography(
    headlineSmall = TextStyle(
        fontSize = 22.sp,
        fontWeight = FontWeight.ExtraBold,
        letterSpacing = (-0.3).sp,
        color = MandiColors.Text
    ),
    titleLarge = TextStyle(
        fontSize = 18.sp,
        fontWeight = FontWeight.ExtraBold,
        letterSpacing = (-0.2).sp,
        color = MandiColors.Text
    ),
    titleMedium = TextStyle(
        fontSize = 15.5.sp,
        fontWeight = FontWeight.Bold,
        color = MandiColors.Text
    ),
    bodyLarge = TextStyle(
        fontSize = 15.sp,
        fontWeight = FontWeight.Medium,
        color = MandiColors.Text
    ),
    bodyMedium = TextStyle(
        fontSize = 13.5.sp,
        fontWeight = FontWeight.Medium,
        color = MandiColors.TextSub
    ),
    labelLarge = TextStyle(
        fontSize = 14.sp,
        fontWeight = FontWeight.ExtraBold,
        letterSpacing = 0.2.sp
    ),
    labelSmall = TextStyle(
        fontSize = 11.5.sp,
        fontWeight = FontWeight.Bold,
        letterSpacing = 0.4.sp
    )
)

@Composable
fun MandiTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = lightColorScheme(
            primary = MandiColors.Primary,
            onPrimary = Color.White,
            primaryContainer = MandiColors.PrimarySoft,
            onPrimaryContainer = MandiColors.Primary,
            secondary = MandiColors.Emerald,
            onSecondary = Color.White,
            secondaryContainer = MandiColors.EmeraldSoft,
            onSecondaryContainer = MandiColors.Emerald,
            tertiary = MandiColors.Amber,
            onTertiary = Color.White,
            tertiaryContainer = MandiColors.AmberSoft,
            onTertiaryContainer = MandiColors.Amber,
            error = MandiColors.Danger,
            onError = Color.White,
            errorContainer = MandiColors.DangerSoft,
            onErrorContainer = MandiColors.Danger,
            background = MandiColors.Bg,
            onBackground = MandiColors.Text,
            surface = MandiColors.Card,
            onSurface = MandiColors.Text,
            surfaceVariant = MandiColors.CardMuted,
            onSurfaceVariant = MandiColors.TextSub,
            outline = MandiColors.Border,
            outlineVariant = MandiColors.Divider
        ),
        typography = MandiTypography,
        content = content
    )
}

/**
 * High-contrast Material 3 Segmented Button toggle for rapid binary/ternary market selections
 * (e.g. Cash vs Khata, Fresh vs Shillak, Per 10Kg vs Per 1 Qty, All vs Cash vs Khata).
 */
data class SegmentedOption<T>(
    val value: T,
    val label: String,
    val activeContainerColor: Color = MandiColors.PrimarySoft,
    val activeContentColor: Color = MandiColors.Primary
)

@Composable
fun <T> MandiSegmentedToggle(
    options: List<SegmentedOption<T>>,
    selectedValue: T,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
    height: Dp = 48.dp
) {
    val haptic = LocalHapticFeedback.current
    SingleChoiceSegmentedButtonRow(
        modifier = modifier
            .fillMaxWidth()
            .height(height)
    ) {
        options.forEachIndexed { index, opt ->
            val selected = opt.value == selectedValue
            SegmentedButton(
                selected = selected,
                onClick = {
                    haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                    onSelect(opt.value)
                },
                shape = SegmentedButtonDefaults.itemShape(index = index, count = options.size),
                border = SegmentedButtonDefaults.borderStroke(
                    color = if (selected) opt.activeContentColor.copy(alpha = 0.35f) else MandiColors.Border,
                    width = 1.dp
                ),
                colors = SegmentedButtonDefaults.colors(
                    activeContainerColor = opt.activeContainerColor,
                    activeContentColor = opt.activeContentColor,
                    inactiveContainerColor = Color.White,
                    inactiveContentColor = MandiColors.TextSub
                ),
                icon = {
                    if (selected) {
                        Icon(
                            imageVector = Icons.Default.Check,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp)
                        )
                    }
                }
            ) {
                Text(
                    text = opt.label,
                    fontWeight = FontWeight.ExtraBold,
                    fontSize = 13.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

@Composable
fun MandiSectionHeader(
    title: String,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
    accentColor: Color = MandiColors.Primary,
    accentSoftColor: Color = MandiColors.PrimarySoft,
    trailing: (@Composable () -> Unit)? = null
) {
    Row(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            if (icon != null) {
                Surface(
                    color = accentSoftColor,
                    shape = RoundedCornerShape(8.dp),
                    modifier = Modifier.size(28.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(icon, contentDescription = null, tint = accentColor, modifier = Modifier.size(17.dp))
                    }
                }
            }
            Text(
                text = title,
                fontSize = 12.5.sp,
                fontWeight = FontWeight.ExtraBold,
                letterSpacing = 0.5.sp,
                color = accentColor
            )
        }
        if (trailing != null) {
            trailing()
        }
    }
}

/**
 * Custom APMC / MandiCRM brand logo matching the adaptive launcher icon.
 */
@Composable
fun MandiBrandLogo(
    size: Dp = 44.dp,
    modifier: Modifier = Modifier
) {
    Box(
        modifier = modifier
            .size(size)
            .clip(RoundedCornerShape(size * 0.26f))
            .background(
                Brush.linearGradient(
                    listOf(MandiColors.Primary, MandiColors.PrimaryMid, MandiColors.Emerald)
                )
            ),
        contentAlignment = Alignment.Center
    ) {
        Canvas(modifier = Modifier.fillMaxSize().padding(size * 0.16f)) {
            val w = this.size.width
            val h = this.size.height

            val receiptPath = Path().apply {
                moveTo(w * 0.12f, h * 0.12f)
                lineTo(w * 0.72f, h * 0.12f)
                lineTo(w * 0.72f, h * 0.90f)
                lineTo(w * 0.60f, h * 0.82f)
                lineTo(w * 0.48f, h * 0.90f)
                lineTo(w * 0.36f, h * 0.82f)
                lineTo(w * 0.24f, h * 0.90f)
                lineTo(w * 0.12f, h * 0.82f)
                close()
            }
            drawPath(receiptPath, color = Color.White)

            drawRoundRect(
                color = MandiColors.Primary,
                topLeft = Offset(w * 0.22f, h * 0.24f),
                size = Size(w * 0.36f, h * 0.08f),
                cornerRadius = CornerRadius(4f, 4f)
            )
            drawRoundRect(
                color = Color(0xFF94A3B8),
                topLeft = Offset(w * 0.22f, h * 0.40f),
                size = Size(w * 0.40f, h * 0.06f),
                cornerRadius = CornerRadius(3f, 3f)
            )
            drawRoundRect(
                color = Color(0xFFCBD5E1),
                topLeft = Offset(w * 0.22f, h * 0.52f),
                size = Size(w * 0.30f, h * 0.06f),
                cornerRadius = CornerRadius(3f, 3f)
            )

            drawRoundRect(
                color = MandiColors.EmeraldSoft,
                topLeft = Offset(w * 0.20f, h * 0.64f),
                size = Size(w * 0.44f, h * 0.14f),
                cornerRadius = CornerRadius(8f, 8f)
            )
            val checkPath = Path().apply {
                moveTo(w * 0.28f, h * 0.71f)
                lineTo(w * 0.35f, h * 0.75f)
                lineTo(w * 0.46f, h * 0.67f)
            }
            drawPath(
                checkPath,
                color = MandiColors.Emerald,
                style = Stroke(width = w * 0.055f, cap = StrokeCap.Round, join = StrokeJoin.Round)
            )

            val leafPath = Path().apply {
                moveTo(w * 0.94f, h * 0.08f)
                quadraticTo(w * 0.68f, h * 0.08f, w * 0.64f, h * 0.34f)
                quadraticTo(w * 0.88f, h * 0.34f, w * 0.94f, h * 0.08f)
                close()
            }
            drawPath(leafPath, color = MandiColors.EmeraldBright)
        }
    }
}

@Composable
fun StatusBadge(
    text: String,
    containerColor: Color,
    contentColor: Color,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null
) {
    Surface(
        color = containerColor,
        shape = RoundedCornerShape(999.dp),
        modifier = modifier
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            if (icon != null) {
                Icon(icon, contentDescription = null, tint = contentColor, modifier = Modifier.size(13.dp))
            }
            Text(
                text = text,
                color = contentColor,
                fontSize = 11.5.sp,
                fontWeight = FontWeight.ExtraBold,
                letterSpacing = 0.2.sp,
                maxLines = 1
            )
        }
    }
}

@Composable
fun EmptyStateCard(
    icon: ImageVector,
    title: String,
    subtitle: String,
    modifier: Modifier = Modifier,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null
) {
    Card(
        colors = CardDefaults.cardColors(containerColor = Color.White),
        border = BorderStroke(1.dp, MandiColors.Divider),
        shape = RoundedCornerShape(16.dp),
        modifier = modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 24.dp, vertical = 28.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Surface(
                color = MandiColors.PrimarySoft,
                shape = CircleShape,
                modifier = Modifier.size(56.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(icon, contentDescription = null, tint = MandiColors.Primary, modifier = Modifier.size(28.dp))
                }
            }
            Text(title, fontWeight = FontWeight.ExtraBold, fontSize = 16.sp, color = MandiColors.Text, textAlign = TextAlign.Center)
            Text(subtitle, fontSize = 13.sp, color = MandiColors.TextSub, textAlign = TextAlign.Center)
            if (actionLabel != null && onAction != null) {
                Spacer(Modifier.height(4.dp))
                Button(
                    onClick = onAction,
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Emerald),
                    modifier = Modifier.height(48.dp)
                ) {
                    Text(actionLabel, fontWeight = FontWeight.ExtraBold)
                }
            }
        }
    }
}

@Composable
fun MandiBottomNavBar(
    currentScreen: AppScreen,
    onNavigate: (AppScreen) -> Unit
) {
    Surface(
        color = Color.White,
        shadowElevation = 6.dp
    ) {
        Column {
            HorizontalDivider(color = MandiColors.Divider, thickness = 1.dp)
            NavigationBar(
                containerColor = Color.White,
                tonalElevation = 0.dp
            ) {
                val items = listOf(
                    Triple(AppScreen.DASHBOARD, "Home", Icons.Default.Home),
                    Triple(AppScreen.SAVED_BILLS, "Bills", Icons.AutoMirrored.Filled.ReceiptLong),
                    Triple(AppScreen.FARMER_REPORT, "Reports", Icons.Default.Assessment),
                    Triple(AppScreen.DATA_EXPORT, "Sync", Icons.Default.Sync)
                )
                items.forEach { (screen, label, icon) ->
                    val selected = currentScreen == screen
                    NavigationBarItem(
                        selected = selected,
                        onClick = { onNavigate(screen) },
                        icon = { Icon(icon, contentDescription = label) },
                        label = {
                            Text(
                                label,
                                fontWeight = if (selected) FontWeight.ExtraBold else FontWeight.Bold,
                                fontSize = 12.sp
                            )
                        },
                        colors = NavigationBarItemDefaults.colors(
                            selectedIconColor = MandiColors.Primary,
                            selectedTextColor = MandiColors.Primary,
                            indicatorColor = MandiColors.PrimarySoft,
                            unselectedIconColor = MandiColors.TextSub,
                            unselectedTextColor = MandiColors.TextSub
                        )
                    )
                }
            }
        }
    }
}

@Composable
fun AutoSuggestTextField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    suggestions: List<String>,
    placeholder: String = "",
    quickPicks: List<String> = emptyList(),
    modifier: Modifier = Modifier,
    leadingIcon: ImageVector? = null,
    focusRequester: FocusRequester? = null,
    imeAction: ImeAction = ImeAction.Next,
    onImeAction: (() -> Unit)? = null,
    onFocused: (() -> Unit)? = null,
    onPick: ((String) -> Unit)? = null
) {
    val haptic = LocalHapticFeedback.current
    var expanded by remember { mutableStateOf(false) }
    var isFocused by remember { mutableStateOf(false) }
    val filtered = remember(value, suggestions) {
        val q = value.trim().lowercase()
        if (q.isEmpty()) suggestions.take(6)
        else suggestions.filter { it.lowercase().contains(q) }.take(6)
    }
    val exactMatch = remember(value, suggestions) {
        val q = value.trim()
        q.isNotEmpty() && suggestions.any { it.equals(q, ignoreCase = true) }
    }

    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        OutlinedTextField(
            value = value,
            onValueChange = {
                onValueChange(it)
                expanded = true
            },
            label = { Text(label, fontWeight = FontWeight.Bold) },
            placeholder = if (placeholder.isNotEmpty()) {
                { Text(placeholder, color = MandiColors.TextSub.copy(alpha = 0.7f)) }
            } else null,
            leadingIcon = if (leadingIcon != null) {
                { Icon(leadingIcon, contentDescription = null, tint = if (isFocused) MandiColors.Primary else MandiColors.TextSub, modifier = Modifier.size(20.dp)) }
            } else null,
            textStyle = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.Bold, color = MandiColors.Text),
            trailingIcon = {
                if (value.isNotEmpty()) {
                    IconButton(onClick = {
                        onValueChange("")
                        expanded = true
                    }) {
                        Icon(Icons.Default.Clear, contentDescription = "Clear", tint = MandiColors.TextSub, modifier = Modifier.size(20.dp))
                    }
                }
            },
            keyboardOptions = KeyboardOptions(imeAction = imeAction),
            keyboardActions = KeyboardActions(
                onNext = {
                    expanded = false
                    onImeAction?.invoke()
                },
                onDone = {
                    expanded = false
                    onImeAction?.invoke()
                }
            ),
            singleLine = true,
            shape = RoundedCornerShape(12.dp),
            colors = OutlinedTextFieldDefaults.colors(
                focusedBorderColor = MandiColors.Primary,
                unfocusedBorderColor = MandiColors.Border,
                focusedLabelColor = MandiColors.Primary,
                unfocusedLabelColor = MandiColors.TextSub,
                focusedContainerColor = Color.White,
                unfocusedContainerColor = Color.White
            ),
            modifier = Modifier
                .fillMaxWidth()
                .then(if (focusRequester != null) Modifier.focusRequester(focusRequester) else Modifier)
                .onFocusChanged { state ->
                    isFocused = state.isFocused
                    if (state.isFocused) {
                        expanded = true
                        onFocused?.invoke()
                    } else {
                        expanded = false
                    }
                }
        )

        if (quickPicks.isNotEmpty() && value.isBlank()) {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                items(quickPicks, key = { it }) { chip ->
                    SuggestionChip(
                        onClick = {
                            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            onValueChange(chip)
                            expanded = false
                            onPick?.invoke(chip)
                        },
                        label = { Text(chip, fontSize = 12.5.sp, fontWeight = FontWeight.Bold) },
                        shape = RoundedCornerShape(8.dp),
                        colors = SuggestionChipDefaults.suggestionChipColors(
                            containerColor = MandiColors.CardMuted,
                            labelColor = MandiColors.Primary
                        ),
                        border = BorderStroke(1.dp, MandiColors.Divider)
                    )
                }
            }
        }

        if (isFocused && expanded && (filtered.isNotEmpty() || (value.trim().isNotEmpty() && !exactMatch))) {
            Surface(
                shape = RoundedCornerShape(12.dp),
                shadowElevation = 6.dp,
                border = BorderStroke(1.dp, MandiColors.Primary.copy(alpha = 0.28f)),
                color = Color.White,
                modifier = Modifier.fillMaxWidth()
            ) {
                Column {
                    filtered.forEachIndexed { idx, item ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(min = 48.dp)
                                .clickable {
                                    haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                    onValueChange(item)
                                    expanded = false
                                    onPick?.invoke(item)
                                }
                                .padding(horizontal = 14.dp, vertical = 12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = item,
                                fontWeight = FontWeight.Bold,
                                fontSize = 15.5.sp,
                                color = MandiColors.Text
                            )
                        }
                        if (idx < filtered.lastIndex) HorizontalDivider(color = MandiColors.Divider)
                    }
                    if (value.trim().isNotEmpty() && !exactMatch) {
                        if (filtered.isNotEmpty()) HorizontalDivider(color = MandiColors.Divider)
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(min = 48.dp)
                                .clickable { expanded = false }
                                .padding(horizontal = 14.dp, vertical = 12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Icon(Icons.Default.AddCircleOutline, contentDescription = null, tint = MandiColors.Emerald, modifier = Modifier.size(18.dp))
                            Text(
                                text = "Use new: \"${value.trim()}\"",
                                fontSize = 13.5.sp,
                                fontWeight = FontWeight.ExtraBold,
                                color = MandiColors.Emerald
                            )
                        }
                    }
                }
            }
        }
    }
}
