package io.github.whoissaaif.impostor.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.Image
import io.github.whoissaaif.impostor.R
import io.github.whoissaaif.impostor.ui.theme.Arcade
import io.github.whoissaaif.impostor.ui.theme.ArcadeGround
import io.github.whoissaaif.impostor.ui.theme.ArcadeInk
import io.github.whoissaaif.impostor.ui.theme.ArcadePaper
import io.github.whoissaaif.impostor.ui.theme.ImpostorTheme

/**
 * A link to the repository, carrying the real GitHub mark.
 *
 * This used to be a cat drawn by hand, on the argument that the official
 * Octocat is someone else's brand art and reads as a sticker on a
 * screen-printed card. That was overruled, and the reasoning was sound: the
 * point of the mark is to be recognised, and a mark nobody recognises is
 * decoration. A personal project linking to its own repository is exactly what
 * the real one is for.
 *
 * It is GitHub's path, unmodified and square, which is the only way their logo
 * guidelines permit it. The Arcade language is carried by the card it sits on
 * — paper fill, one keyline, one hard offset shadow — rather than by meddling
 * with the mark itself.
 *
 * The mark carries no text, so the button names itself; see
 * [ArcadeSquareButton], which does the same.
 */
@Composable
fun GitHubMark(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    size: Dp = 40.dp,
) {
    // The same square as every other icon button in the app: paper fill, one
    // keyline, the hard offset shadow drawn by the surface behind it.
    val shape = MaterialTheme.shapes.extraSmall
    val interaction = remember { MutableInteractionSource() }
    val travel = pressTravel(interaction, Arcade.ShadowOffsetSmall)
    Box(
        modifier = modifier
            .size(size)
            .offset(x = travel, y = travel)
            .clip(shape)
            .background(ArcadePaper)
            .border(Arcade.Keyline, ArcadeInk, shape)
            .clickable(
                interactionSource = interaction,
                indication = null,
                role = Role.Button,
                onClick = onClick,
            )
            .semantics { contentDescription = "Impostor on GitHub" },
        contentAlignment = Alignment.Center,
    ) {
        Image(
            painter = painterResource(R.drawable.ic_github),
            contentDescription = null,
            colorFilter = ColorFilter.tint(ArcadeInk),
            modifier = Modifier.size(size * 0.55f),
        )
    }
}

@Preview(showBackground = true, backgroundColor = 0xFFF4EFE2)
@Composable
private fun GitHubMarkPreview() {
    ImpostorTheme {
        Box(Modifier.background(ArcadeGround).padding(24.dp)) {
            GitHubMark(onClick = {})
        }
    }
}
