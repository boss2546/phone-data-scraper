/*
 * Copyright 2026 The Android Open Source Project
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

package com.copv2.mimsforwarder.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val TacticalDarkColorScheme = darkColorScheme(
    primary = Color(0xFF4D7C52),
    onPrimary = Color(0xFFFFFFFF),
    primaryContainer = Color(0xFF1B3322),
    onPrimaryContainer = Color(0xFFD9F99D),
    secondary = Color(0xFF38BDF8),
    onSecondary = Color(0xFF082F49),
    background = Color(0xFF0A0E12),
    onBackground = Color(0xFFE2E8F0),
    surface = Color(0xFF121820),
    onSurface = Color(0xFFE2E8F0),
    surfaceVariant = Color(0xFF18222D),
    onSurfaceVariant = Color(0xFF94A3B8),
    outline = Color(0xFF2D3B4D),
    error = Color(0xFFDC2626),
    onError = Color(0xFFFFFFFF),
)

@Composable
fun MIMSForwarderTheme(
    darkTheme: Boolean = true,
    dynamicColor: Boolean = false,
    content: @Composable () -> Unit
) {
    MaterialTheme(
        colorScheme = TacticalDarkColorScheme,
        typography = Typography,
        content = content
    )
}

