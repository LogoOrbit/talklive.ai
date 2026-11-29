package app.talklive.ui.about

import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Language
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.talklive.R
import app.talklive.ui.components.BrandGradient

/** TalkLive's own profiles (the same list as the website footer, scripts/data/social.js). */
data class SocialLink(val name: String, val handle: String, val url: String, val icon: ImageVector)

private fun glyph(name: String, vararg parts: Triple<String, Boolean, Boolean>): ImageVector {
    // parts: (path data, stroked?, even-odd fill?)
    val b = ImageVector.Builder(name, 24.dp, 24.dp, 24f, 24f)
    for ((d, stroked, evenOdd) in parts) {
        if (stroked) b.addPath(
            addPathNodes(d), fill = null, stroke = SolidColor(Color.Black), strokeLineWidth = 2f,
            strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round,
        )
        else b.addPath(addPathNodes(d), fill = SolidColor(Color.Black), pathFillType = if (evenOdd) PathFillType.EvenOdd else PathFillType.NonZero)
    }
    return b.build()
}
private fun s(d: String) = Triple(d, true, false)
private fun f(d: String, evenOdd: Boolean = false) = Triple(d, false, evenOdd)

val SOCIAL_LINKS: List<SocialLink> by lazy {
    listOf(
        SocialLink("Instagram", "@talklive.app", "https://www.instagram.com/talklive.app/", glyph("ig",
            s("M8,3h8a5,5 0 0 1 5,5v8a5,5 0 0 1 -5,5h-8a5,5 0 0 1 -5,-5v-8a5,5 0 0 1 5,-5z"),
            s("M7.8,12a4.2,4.2 0 1 0 8.4,0a4.2,4.2 0 1 0 -8.4,0"),
            f("M16.1,6.6a1.3,1.3 0 1 0 2.6,0a1.3,1.3 0 1 0 -2.6,0"))),
        SocialLink("Facebook", "TalkLive", "https://www.facebook.com/people/TalkLive/61591751700039/", glyph("fb",
            f("M13.5,21v-7.6h2.6l0.4,-3h-3V8.5c0,-0.9 0.3,-1.5 1.5,-1.5h1.6V4.3c-0.3,0 -1.2,-0.1 -2.3,-0.1c-2.3,0 -3.9,1.4 -3.9,4v2.2H7.8v3h2.6V21z"))),
        SocialLink("X", "@talkliveapp", "https://x.com/talkliveapp", glyph("x",
            f("M3.5,3.5h5.2l11.8,17h-5.2z"), s("M19.8,3.5L4.2,20.5"))),
        SocialLink("TikTok", "@talkliveapp", "https://www.tiktok.com/@talkliveapp", glyph("tt",
            s("M14,3.5v11.2a3.7,3.7 0 1 1 -3.7,-3.7"), s("M14,3.5c0.4,2.7 2.3,4.6 5,4.9"))),
        SocialLink("YouTube", "@talkliveapp", "https://www.youtube.com/@talkliveapp", glyph("yt",
            f("M6.5,5h11A4.5,4.5 0 0 1 22,9.5v5a4.5,4.5 0 0 1 -4.5,4.5h-11A4.5,4.5 0 0 1 2,14.5v-5A4.5,4.5 0 0 1 6.5,5zM10,8.6v6.8l5.6,-3.4z", evenOdd = true))),
        SocialLink("Pinterest", "@talklive.app", "https://www.pinterest.com/talklive.app/", glyph("pin",
            s("M3,12a9,9 0 1 0 18,0a9,9 0 1 0 -18,0"),
            s("M11.6,8.2c2.6,-0.6 4.6,0.8 4.3,3.1c-0.3,2.3 -2.5,3.4 -4.3,2.4M11.9,9.6L9.8,20.4"))),
        SocialLink("Email", "info@talklive.app", "mailto:info@talklive.app", glyph("mail",
            s("M6,5h12a3,3 0 0 1 3,3v8a3,3 0 0 1 -3,3h-12a3,3 0 0 1 -3,-3v-8a3,3 0 0 1 3,-3z"), s("M4,7l8,6l8,-6"))),
    )
}

/** Same-size grey icons in a row: TalkLive on social media. */
@Composable
fun SocialLinksRow(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val grey = Color(0xFF8A93A3)
    Row(modifier, horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically) {
        SOCIAL_LINKS.forEach { l ->
            Box(
                Modifier.size(40.dp).clip(CircleShape).border(1.dp, grey.copy(alpha = 0.35f), CircleShape)
                    .clickable { runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(l.url))) } },
                contentAlignment = Alignment.Center,
            ) { Icon(l.icon, l.name, tint = grey, modifier = Modifier.size(18.dp)) }
        }
    }
}

/** Profile > About TalkLive: what it is and how it started. */
@Composable
fun AboutScreen(onBack: () -> Unit) {
    BackHandler(onBack = onBack)
    val context = LocalContext.current
    fun open(url: String) = runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        Row(Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 4.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, stringResource(R.string.back)) }
            Text(stringResource(R.string.about_title), style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onBackground)
        }
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).navigationBarsPadding()) {
            Spacer(Modifier.height(8.dp))
            Text(stringResource(R.string.about_kicker).uppercase(), style = MaterialTheme.typography.labelMedium, color = app.talklive.ui.theme.AccentText, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(6.dp))
            Text(stringResource(R.string.about_headline), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.ExtraBold, color = MaterialTheme.colorScheme.onBackground)
            Spacer(Modifier.height(10.dp))
            Text(stringResource(R.string.about_lead), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)

            Spacer(Modifier.height(20.dp))
            Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface) {
                Column(Modifier.padding(18.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(48.dp).clip(CircleShape).background(BrandGradient), contentAlignment = Alignment.Center) {
                            Text("A", color = Color.White, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.ExtraBold)
                        }
                        Spacer(Modifier.width(12.dp))
                        Text(stringResource(R.string.about_founder_hi), style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onSurface)
                    }
                    Spacer(Modifier.height(12.dp))
                    Text(stringResource(R.string.about_founder_1), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurface)
                    Spacer(Modifier.height(10.dp))
                    Text(stringResource(R.string.about_founder_2), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurface)
                }
            }

            Spacer(Modifier.height(24.dp))
            Text(stringResource(R.string.about_journey), style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onBackground)
            Spacer(Modifier.height(12.dp))
            listOf(
                R.string.about_j1_t to R.string.about_j1, R.string.about_j2_t to R.string.about_j2, R.string.about_j3_t to R.string.about_j3,
                R.string.about_j4_t to R.string.about_j4, R.string.about_j5_t to R.string.about_j5, R.string.about_j6_t to R.string.about_j6,
            ).forEachIndexed { i, (t, b) -> JourneyStep(stringResource(t), stringResource(b), last = i == 5) }

            Spacer(Modifier.height(20.dp))
            Text(stringResource(R.string.about_follow), style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onBackground)
            Spacer(Modifier.height(4.dp))
            Text(stringResource(R.string.about_follow_sub), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.height(14.dp))
            SocialLinksRow(Modifier.fillMaxWidth())

            Spacer(Modifier.height(24.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                LinkChip(stringResource(R.string.about_website), Modifier.weight(1f)) { open("${app.talklive.net.ServerConfig.url}/about") }
                LinkChip(stringResource(R.string.community_title), Modifier.weight(1f)) { open("${app.talklive.net.ServerConfig.url}/community") }
            }
            Spacer(Modifier.height(16.dp))
            Text(
                stringResource(R.string.about_version, app.talklive.BuildConfig.VERSION_NAME),
                style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.align(Alignment.CenterHorizontally),
            )
            Spacer(Modifier.height(24.dp))
        }
    }
}

@Composable
private fun JourneyStep(title: String, body: String, last: Boolean) {
    Row {
        Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.width(20.dp)) {
            Box(Modifier.padding(top = 4.dp).size(12.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary))
            if (!last) Box(Modifier.width(2.dp).height(64.dp).background(MaterialTheme.colorScheme.outlineVariant))
        }
        Spacer(Modifier.width(10.dp))
        Column(Modifier.padding(bottom = 14.dp)) {
            Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onBackground)
            Spacer(Modifier.height(2.dp))
            Text(body, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun LinkChip(label: String, modifier: Modifier, onClick: () -> Unit) {
    Surface(
        onClick = onClick, shape = RoundedCornerShape(14.dp), color = Color.Transparent,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), modifier = modifier,
    ) {
        Row(Modifier.padding(horizontal = 14.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
            Icon(Icons.Rounded.Language, null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(8.dp))
            Text(label, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurface)
        }
    }
}
