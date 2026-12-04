package com.mettyoung.deconstructchinese.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Lightbulb
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.mettyoung.deconstructchinese.model.TranslationState
import com.mettyoung.deconstructchinese.ui.theme.BluePrimary
import com.mettyoung.deconstructchinese.ui.theme.Divider
import com.mettyoung.deconstructchinese.ui.theme.GoldAccent
import com.mettyoung.deconstructchinese.ui.theme.Surface
import com.mettyoung.deconstructchinese.ui.theme.TextPrimary
import com.mettyoung.deconstructchinese.ui.theme.TextSecondary

// FR3 — docs/specs/fr3-how-to-use-card.md

/** Card shows only in the empty state, until dismissed. */
fun shouldShowHowToUse(dismissed: Boolean, inputText: String, state: TranslationState): Boolean =
    !dismissed && inputText.isBlank() && state is TranslationState.Idle

const val SELECTION_TIP =
    "Select text in any app and choose \"Deconstruct Chinese\" for a quick popup translation."

fun howToUseTips(supportsSelectionTranslate: Boolean): List<String> = buildList {
    add("Type or paste Chinese or English — it translates as you type.")
    add("Tap ⇄ to switch direction.")
    add("Every translation comes with pinyin and a word-by-word breakdown.")
    add("Tap the bookmark on a word to save it. Saved words climb the list each time you meet them again.")
    if (supportsSelectionTranslate) add(SELECTION_TIP)
}

@Composable
fun HowToUseCard(
    tips: List<String>,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier
) {
    Card(
        modifier = modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = Surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 0.dp),
        border = BorderStroke(1.dp, Divider.copy(alpha = 0.5f))
    ) {
        Column(Modifier.padding(start = 16.dp, end = 8.dp, top = 8.dp, bottom = 4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    Icons.Default.Lightbulb,
                    contentDescription = null,
                    tint = GoldAccent,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(Modifier.width(8.dp))
                SectionLabel("HOW TO USE", color = BluePrimary, modifier = Modifier.weight(1f))
                IconButton(onClick = onDismiss, modifier = Modifier.size(32.dp)) {
                    Icon(
                        Icons.Default.Close,
                        contentDescription = "Dismiss tips",
                        tint = TextSecondary.copy(alpha = 0.6f),
                        modifier = Modifier.size(16.dp)
                    )
                }
            }
            Column(
                modifier = Modifier.padding(top = 4.dp, end = 8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                tips.forEach { tip ->
                    Row {
                        Text("•", color = BluePrimary, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                        Spacer(Modifier.width(8.dp))
                        Text(tip, color = TextSecondary, fontSize = 14.sp, lineHeight = 20.sp)
                    }
                }
            }
            TextButton(
                onClick = onDismiss,
                colors = ButtonDefaults.textButtonColors(contentColor = BluePrimary),
                modifier = Modifier.align(Alignment.End)
            ) {
                Text("Got it", fontWeight = FontWeight.Bold, color = BluePrimary)
            }
        }
    }
}
