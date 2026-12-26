package io.github.whoissaaif.impostor.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import io.github.whoissaaif.impostor.ui.theme.Arcade
import io.github.whoissaaif.impostor.ui.theme.ArcadeGround
import io.github.whoissaaif.impostor.ui.theme.ArcadeInk
import io.github.whoissaaif.impostor.ui.theme.ArcadePaper
import io.github.whoissaaif.impostor.ui.theme.ImpostorTheme

/**
 * A link to the repository, drawn rather than imported.
 *
 * The official Octocat is a piece of someone else's brand art: it has soft
 * curves, no keyline and a logotype's proportions, and dropping it onto a
 * screen-printed card would read as a sticker rather than part of the app. So
 * this is a cat of our own in the Arcade language — flat ink on paper, one
 * keyline, one hard offset shadow, eyes punched out of the silhouette rather
 * than drawn on top of it.
 *
 * The glyph carries no text, so the button names itself; see
 * [ArcadeSquareButton], which does the same.
 */
@Composable
fun GitHubMark(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    label: String = "Impostor on GitHub",
) {
    val shape = MaterialTheme.shapes.small
    Box(modifier = modifier.padding(end = Arcade.ShadowOffsetSmall, bottom = Arcade.ShadowOffsetSmall)) {
        Box(
            modifier = Modifier
                .size(Arcade.Touch)
                .offsetShadow(shape, Arcade.ShadowOffsetSmall)
                .clip(shape)
                .background(ArcadePaper)
                .border(Arcade.Keyline, ArcadeInk, shape)
                .clickable(role = Role.Button, onClick = onClick)
                .semantics { contentDescription = label },
            contentAlignment = Alignment.Center,
        ) {
            Canvas(Modifier.size(24.dp)) {
                // Everything is in units of the 24dp box, so the mark scales
                // with the canvas rather than being pinned to one density.
                val u = size.minDimension / 24f
                fun p(x: Float, y: Float) = Offset(x * u, y * u)

                // Ears first: triangles the head then sits over, so the join
                // needs no curve fitting.
                val ears = Path().apply {
                    moveTo(5.6f * u, 9.5f * u)
                    lineTo(7.4f * u, 3.4f * u)
                    lineTo(11.4f * u, 7.2f * u)
                    close()
                    moveTo(18.4f * u, 9.5f * u)
                    lineTo(16.6f * u, 3.4f * u)
                    lineTo(12.6f * u, 7.2f * u)
                    close()
                }
                drawPath(ears, ArcadeInk)

                // The tail: a flick to the lower right, the one asymmetry that
                // stops the mark reading as a plain cat face.
                val tail = Path().apply {
                    moveTo(17.2f * u, 17.6f * u)
                    quadraticTo(22.4f * u, 18.2f * u, 20.2f * u, 23.0f * u)
                    quadraticTo(19.4f * u, 20.0f * u, 15.6f * u, 20.2f * u)
                    close()
                }
                drawPath(tail, ArcadeInk)

                drawCircle(color = ArcadeInk, radius = 6.6f * u, center = p(12f, 13.4f))
                // Punched out of the silhouette rather than drawn on it: the
                // ground shows through, which is what the themed launcher icon
                // taught us to rely on.
                drawCircle(color = ArcadePaper, radius = 1.45f * u, center = p(9.5f, 12.4f))
                drawCircle(color = ArcadePaper, radius = 1.45f * u, center = p(14.5f, 12.4f))
            }
        }
    }
}

@Preview(showBackground = true, backgroundColor = 0xFFF4EFE2, widthDp = 120)
@Composable
private fun GitHubMarkPreview() {
    ImpostorTheme {
        Box(Modifier.background(ArcadeGround).padding(Arcade.ScreenPadding)) {
            GitHubMark(onClick = {})
        }
    }
}
