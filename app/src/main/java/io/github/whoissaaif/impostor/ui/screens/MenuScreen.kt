package io.github.whoissaaif.impostor.ui.screens

import android.content.Context
import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.GenericShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import io.github.whoissaaif.impostor.BuildConfig
import io.github.whoissaaif.impostor.ui.GameViewModel
import io.github.whoissaaif.impostor.ui.components.ArcadeButton
import io.github.whoissaaif.impostor.ui.components.ArcadeSectionLabel
import io.github.whoissaaif.impostor.ui.components.GitHubMark
import io.github.whoissaaif.impostor.ui.components.offsetShadow
import io.github.whoissaaif.impostor.ui.theme.Arcade
import io.github.whoissaaif.impostor.ui.theme.ArcadeAccent
import io.github.whoissaaif.impostor.ui.theme.ArcadeDanger
import io.github.whoissaaif.impostor.ui.theme.ArcadeGround
import io.github.whoissaaif.impostor.ui.theme.ArcadeInfo
import io.github.whoissaaif.impostor.ui.theme.ArcadeInk
import io.github.whoissaaif.impostor.ui.theme.ArcadeMuted
import io.github.whoissaaif.impostor.ui.theme.ArcadePaper

/**
 * The front door.
 *
 * The setup screen used to be the first thing a table saw, which is why there
 * was no way back to zero: once a board existed every route led through "Deal
 * round N", and nothing offered to start again. Starting again is now one tap,
 * and it costs nothing — a new game is a new board beside the old one rather
 * than the old one wiped.
 *
 * What was wrong with this screen was never the layout: there was nothing to
 * look at. The hand of cards is the fix, and it does the work the four stacked
 * buttons were being asked to do on their own.
 */
@Composable
fun MenuScreen(vm: GameViewModel, onExit: () -> Unit) {
    val context = LocalContext.current

    // Not scrollable, so the footer sits on the bottom edge. Inside a
    // verticalScroll the available height is infinite, a weight measures to
    // nothing, and the mark ends up stranded halfway up a tall phone.
    //
    // The art carries the weight rather than a bare spacer, which puts the
    // priority in the right order: on a short screen or at a very large font
    // the hand is what gives way, never a button or the footer. It clips from
    // the top, so what is lost is the cards' shoulders and they read as rising
    // off the bottom edge — which is how they are drawn anyway.
    ArcadeScreen(scrollable = false) {
        ArcadeSectionLabel("A party game for 3\u201320")
        Text("Impostor", style = MaterialTheme.typography.displayLarge, color = ArcadeInk)

        DealtHand(modifier = Modifier.weight(1f))

        ArcadeButton(
            text = "New game",
            onClick = vm::newGame,
            modifier = Modifier.fillMaxWidth(),
        )
        // Always live, even with nothing saved. A disabled button with a
        // caption under it spends two rows of the front door explaining an
        // absence; the list itself can say "no saved games" in the one place
        // somebody looking for a saved game will actually go.
        ArcadeButton(
            text = "Continue game",
            onClick = vm::openSavedGames,
            color = ArcadeInfo,
            modifier = Modifier.fillMaxWidth(),
        )
        // Paired on one row: both are doors out of the menu rather than ways
        // into a game, and giving each a full-width slab of its own was what
        // made the front door read as a list of four equal things.
        Row(horizontalArrangement = Arrangement.spacedBy(Arcade.GapSmall)) {
            ArcadeButton(
                text = "Settings",
                onClick = vm::openSettings,
                color = ArcadePaper,
                modifier = Modifier.weight(1f),
            )
            ArcadeButton(
                text = "Exit",
                onClick = onExit,
                color = ArcadePaper,
                modifier = Modifier.weight(1f),
            )
        }

        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                "v${BuildConfig.VERSION_NAME}",
                style = MaterialTheme.typography.bodySmall,
                color = ArcadeMuted,
                modifier = Modifier.weight(1f),
            )
            GitHubMark(onClick = { openRepository(context) })
        }
    }
}

/**
 * A hand of three cards, one of them not like the others.
 *
 * Sized from the width rather than in fixed dp, so it holds together from a
 * 320dp phone to a tablet: each card takes a third of the row and derives its
 * height from the card proportion. The middle one is lifted and the outer two
 * are turned a few degrees, which is the difference between a hand and three
 * rectangles in a row.
 */
@Composable
private fun DealtHand(modifier: Modifier = Modifier) {
    BoxWithConstraints(
        modifier = modifier.fillMaxWidth().clipToBounds(),
        contentAlignment = Alignment.Center,
    ) {
        // The hand is limited by the width of the phone, not by the height it
        // is given: three cards side by side at this proportion run out of room
        // across long before they run out of room down. Overlapping them is
        // what buys the height back, and it is also what makes three cards read
        // as a hand rather than as a row.
        //
        // So the card is measured from whichever runs out first, and capped so
        // a tablet does not get one the size of a door.
        //
        // Both budgets hold room back for the turn, and that is the part worth
        // writing down: a rotated card is wider and taller than the box it is
        // laid out in, because layout measures it square and the corners then
        // swing outside. At 11 degrees a card this size stands about 17dp proud
        // on each outer edge. Measuring against the full width looks right in
        // the source and clips both ends of the hand on a real phone.
        val widest = (maxWidth - TURN_ROOM + OVERLAP * 2) / 3 / CARD_RATIO
        val tallest = maxHeight - TURN_ROOM
        val cardHeight = minOf(widest, tallest).coerceIn(110.dp, 240.dp)

        Row(
            modifier = Modifier.height(cardHeight),
            horizontalArrangement = Arrangement.spacedBy(-OVERLAP),
            verticalAlignment = Alignment.Bottom,
        ) {
            HandCard(turn = -11f, lift = 0.dp, fill = ArcadeInfo, mark = Mark.SQUARE)
            HandCard(
                turn = -2f,
                lift = cardHeight * 0.08f,
                fill = ArcadeInfo,
                mark = Mark.TRIANGLE,
            )
            HandCard(turn = 9f, lift = 0.dp, fill = ArcadeAccent, mark = Mark.DISC)
        }
    }
}

/** How far each card hides behind the one before it. */
private val OVERLAP = 34.dp

/** What the turned corners need, beyond the box the cards are laid out in. */
private val TURN_ROOM = 48.dp

/** Width over height. A playing card, near enough. */
private const val CARD_RATIO = 0.72f

/** The three marks the hand carries, one to a card. */
private enum class Mark { SQUARE, TRIANGLE, DISC }

/**
 * One card of the hand.
 *
 * [turn] goes on a `graphicsLayer`, which draws the keyline and the hard shadow
 * turned with it: a shadow that stayed square under a tilted card would read as
 * a drop shadow, which is the one thing this language does not have.
 *
 * Each card carries a different mark. Everything that is not ink takes a
 * keyline, so the shape has an edge against the card under it.
 */
@Composable
private fun RowScope.HandCard(turn: Float, lift: Dp, fill: Color, mark: Mark) {
    val shape = MaterialTheme.shapes.medium
    Box(
        modifier = Modifier
            .fillMaxHeight()
            .aspectRatio(CARD_RATIO)
            .offset(y = -lift)
            .graphicsLayer { rotationZ = turn }
            .offsetShadow(shape)
            .clip(shape)
            .background(fill)
            .border(Arcade.Keyline, ArcadeInk, shape),
        contentAlignment = Alignment.Center,
    ) {
        val size = Modifier.fillMaxWidth(0.4f).aspectRatio(1f)
        val markShape = when (mark) {
            Mark.SQUARE -> MaterialTheme.shapes.extraSmall
            Mark.TRIANGLE -> TriangleShape
            Mark.DISC -> CircleShape
        }
        val markColor = when (mark) {
            Mark.SQUARE -> ArcadeAccent
            // The ground colour, so the triangle reads as a hole cut in the
            // card rather than a shape laid on it.
            Mark.TRIANGLE -> ArcadeGround
            Mark.DISC -> ArcadeDanger
        }
        Box(
            size
                .clip(markShape)
                .background(markColor)
                .border(Arcade.Keyline, ArcadeInk, markShape),
        )
    }
}

/**
 * An equilateral-ish triangle, point up, filling its box.
 *
 * A [GenericShape] rather than a drawn path, so the clip and the keyline
 * follow the same outline. A border round a box with a triangle painted
 * inside it would be a square border.
 */
private val TriangleShape = GenericShape { s, _ ->
    moveTo(s.width / 2f, 0f)
    lineTo(s.width, s.height)
    lineTo(0f, s.height)
    close()
}

/**
 * Opens the repository in whatever the device uses for links.
 *
 * Wrapped because a device with no browser at all will throw, and a party game
 * crashing on its own menu over a link nobody had to press would be absurd.
 */
private fun openRepository(context: Context) {
    val intent = Intent(Intent.ACTION_VIEW, REPOSITORY.toUri())
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { context.startActivity(intent) }
}

const val REPOSITORY = "https://github.com/whoissaaif/impostor"
