package io.github.whoissaaif.impostor.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable

/**
 * The app's only theme. Deliberately takes no `darkTheme` or `dynamicColor`
 * parameter: see [ArcadeColorScheme] for why.
 */
@Composable
fun ImpostorTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = ArcadeColorScheme,
        typography = ArcadeTypography,
        shapes = ArcadeShapes,
        content = content,
    )
}
