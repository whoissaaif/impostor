@file:OptIn(ExperimentalTextApi::class)

package io.github.whoissaaif.impostor.ui.theme

import androidx.compose.material3.Typography
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import io.github.whoissaaif.impostor.R

/**
 * Headings. One weight only — Archivo Black has nothing else — always uppercase
 * at the call site, never via a text transform.
 */
val Archivo = FontFamily(Font(R.font.archivo_black, FontWeight.Black))

/**
 * Body text. DM Sans ships only as a variable font, so each weight is the same
 * file asked for a different point on the `wght` axis. That costs one 240 KB
 * asset instead of three static cuts, and needs API 26+, which minSdk 30 clears.
 */
val DmSans = FontFamily(
    Font(
        R.font.dm_sans,
        FontWeight.Normal,
        variationSettings = FontVariation.Settings(FontVariation.weight(400)),
    ),
    Font(
        R.font.dm_sans,
        FontWeight.Medium,
        variationSettings = FontVariation.Settings(FontVariation.weight(500)),
    ),
    Font(
        R.font.dm_sans,
        FontWeight.Bold,
        variationSettings = FontVariation.Settings(FontVariation.weight(700)),
    ),
)

/** Keeps big Archivo headings from sitting low in their own line box. */
private val TrimmedLines = LineHeightStyle(
    alignment = LineHeightStyle.Alignment.Center,
    trim = LineHeightStyle.Trim.None,
)

private fun heading(size: Int, lineHeight: Int, tracking: Double) = TextStyle(
    fontFamily = Archivo,
    fontWeight = FontWeight.Black,
    fontSize = size.sp,
    lineHeight = lineHeight.sp,
    letterSpacing = tracking.em,
    lineHeightStyle = TrimmedLines,
)

private fun body(size: Int, lineHeight: Int, weight: FontWeight, tracking: Double = 0.0) = TextStyle(
    fontFamily = DmSans,
    fontWeight = weight,
    fontSize = size.sp,
    lineHeight = lineHeight.sp,
    letterSpacing = tracking.em,
)

/**
 * Tight tracking on the large headings and loose on the small uppercase labels:
 * Archivo Black is dense enough that big sizes need pulling in, while an
 * 11sp all-caps label is unreadable without air between the letters.
 */
internal val ArcadeTypography = Typography(
    displayLarge = heading(44, 46, -0.03),
    displayMedium = heading(36, 38, -0.02),
    displaySmall = heading(30, 34, -0.02),
    headlineLarge = heading(28, 32, -0.015),
    headlineMedium = heading(22, 26, -0.01),
    headlineSmall = heading(18, 22, 0.0),
    titleLarge = heading(16, 20, 0.02),
    titleMedium = body(16, 22, FontWeight.Bold),
    titleSmall = body(14, 20, FontWeight.Bold),
    bodyLarge = body(16, 24, FontWeight.Normal),
    bodyMedium = body(14, 20, FontWeight.Normal),
    bodySmall = body(12, 17, FontWeight.Normal),
    labelLarge = body(14, 18, FontWeight.Bold, 0.02),
    labelMedium = body(12, 16, FontWeight.Bold, 0.06),
    labelSmall = body(11, 14, FontWeight.Bold, 0.1),
)
