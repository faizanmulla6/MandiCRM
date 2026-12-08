package com.cmech.mandicrm.mobile.ui

import android.graphics.BitmapFactory
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AddCircleOutline
import androidx.compose.material.icons.filled.Clear
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cmech.mandicrm.mobile.data.VegetableItem
import java.io.File
import java.util.Locale

data class IndianVegVisual(
    val name: String,
    val localName: String,
    val picture: String,
    val bgColor: Color,
    val accentColor: Color,
    val unit: String = "Kg",
    val rateDivisor: Int = 10
)

object VegetableCatalog {
    val commonIndianVegetables: List<IndianVegVisual> = listOf(
        IndianVegVisual("Bhendi", "Lady Finger", "🫛", Color(0xFFD1FAE5), Color(0xFF047857), "Kg", 10),
        IndianVegVisual("Cabbage", "Patta Gobhi", "🥬", Color(0xFFECFCCB), Color(0xFF4D7C0F), "Kg", 10),
        IndianVegVisual("Flower", "Cauliflower", "🥦", Color(0xFFF1F5F9), Color(0xFF334155), "Qty", 1),
        IndianVegVisual("Tomato", "Tamatar", "🍅", Color(0xFFFEE2E2), Color(0xFFDC2626), "Qty", 1),
        IndianVegVisual("Potato (Batata)", "Batata / Aloo", "🥔", Color(0xFFFEF3C7), Color(0xFFB45309), "Kg", 10),
        IndianVegVisual("Onion (Kanda • Eerulli)", "Kanda / Eerulli", "🧅", Color(0xFFFCE7F3), Color(0xFFBE185D), "Kg", 10),
        IndianVegVisual("Brinjal (Vangi, Badanekayi)", "Vangi / Badanekayi", "🍆", Color(0xFFF3E8FF), Color(0xFF7E22CE), "Kg", 10),
        IndianVegVisual("Dudhi (Sorekayi)", "Sorekayi / Lauki", "🍈", Color(0xFFECFCCB), Color(0xFF65A30D), "Qty", 12),
        IndianVegVisual("Dodki (Heerekayi)", "Heerekayi / Turai", "🥒", Color(0xFFECFCCB), Color(0xFF3F6212), "Kg", 10),
        IndianVegVisual("Karle (Hagalakayi)", "Hagalakayi / Karela", "🥒", Color(0xFFD1FAE5), Color(0xFF065F46), "Kg", 10),
        IndianVegVisual("G4 Mirchi", "Spicy Chilli", "🌶️", Color(0xFFFEE2E2), Color(0xFFB91C1C), "Kg", 10),
        IndianVegVisual("Green Chilli (Hirvi Mirchi)", "Hirvi Mirchi", "🌶️", Color(0xFFDCFCE7), Color(0xFF15803D), "Kg", 10),
        IndianVegVisual("Capsicum (Dabbu)", "Dabbu Mirchi", "🫑", Color(0xFFDCFCE7), Color(0xFF166534), "Kg", 10),
        IndianVegVisual("Jawari Kakdi", "Desi Cucumber", "🥒", Color(0xFFDCFCE7), Color(0xFF16A34A), "Kg", 10),
        IndianVegVisual("Pani Kakdi", "Water Cucumber", "🥒", Color(0xFFECFCCB), Color(0xFF65A30D), "Kg", 10),
        IndianVegVisual("Carrot", "Gajar", "🥕", Color(0xFFFFEDD5), Color(0xFFEA580C), "Kg", 10),
        IndianVegVisual("Gajar", "Desi Carrot", "🥕", Color(0xFFFFEDD5), Color(0xFFC2410C), "Kg", 10),
        IndianVegVisual("Beetroot (Beet)", "Beet / Chukandar", "🫜", Color(0xFFFCE7F3), Color(0xFF9D174D), "Kg", 10),
        IndianVegVisual("Bhopla (Kumbalakayi)", "Kumbalakayi / Kaddu", "🎃", Color(0xFFFFEDD5), Color(0xFFC2410C), "Kg", 10),
        IndianVegVisual("Shevga (Nuggekayi)", "Nuggekayi / Drumstick", "🎋", Color(0xFFDCFCE7), Color(0xFF15803D), "Kg", 10),
        IndianVegVisual("Matar (Batani)", "Batani / Green Peas", "🫛", Color(0xFFDCFCE7), Color(0xFF15803D), "Kg", 10),
        IndianVegVisual("Beans", "French Beans", "🫛", Color(0xFFD1FAE5), Color(0xFF047857), "Kg", 10),
        IndianVegVisual("Gawar (Gorikayi)", "Gorikayi", "🫛", Color(0xFFECFCCB), Color(0xFF4D7C0F), "Kg", 10),
        IndianVegVisual("Javari Gawar", "Desi Gawar", "🫛", Color(0xFFDCFCE7), Color(0xFF15803D), "Kg", 10),
        IndianVegVisual("Val Papdi (Avarekalu)", "Avarekalu", "🫛", Color(0xFFECFCCB), Color(0xFF3F6212), "Kg", 10),
        IndianVegVisual("Papdi (Chapparadavare)", "Chapparadavare", "🫛", Color(0xFFDCFCE7), Color(0xFF166534), "Kg", 10),
        IndianVegVisual("Tindli (Thondekayi)", "Thondekayi", "🥒", Color(0xFFDCFCE7), Color(0xFF15803D), "Kg", 10),
        IndianVegVisual("Padwal", "Snake Gourd", "🥒", Color(0xFFECFCCB), Color(0xFF4D7C0F), "Kg", 10),
        IndianVegVisual("Ratale (Genasu)", "Genasu / Sweet Potato", "🍠", Color(0xFFFFEDD5), Color(0xFF9A3412), "Kg", 10),
        IndianVegVisual("Suran", "Elephant Yam", "🥔", Color(0xFFFEF3C7), Color(0xFF92400E), "Kg", 10),
        IndianVegVisual("Kadhipatta", "Curry Leaves", "🍃", Color(0xFFECFCCB), Color(0xFF3F6212), "Kg", 10),
        IndianVegVisual("Garlic (Lasun)", "Lasun / Bellulli", "🧄", Color(0xFFF1F5F9), Color(0xFF475569), "Kg", 10),
        IndianVegVisual("Ginger (Ale)", "Ale / Shunti", "🫚", Color(0xFFFEF3C7), Color(0xFFD97706), "Kg", 10),
        IndianVegVisual("Sweet Corn (Makka)", "Makka / Bhutta", "🌽", Color(0xFFFEF9C3), Color(0xFFA16207), "Qty", 1),
        IndianVegVisual("Muli (Mullangi)", "Mullangi / Radish", "🫜", Color(0xFFF8FAFC), Color(0xFF475569), "Qty", 1),
        IndianVegVisual("Spring Onion (Kanda Paat)", "Kanda Paat", "🧅", Color(0xFFDCFCE7), Color(0xFF15803D), "Qty", 100),
        IndianVegVisual("Palak", "Spinach", "🥬", Color(0xFFDCFCE7), Color(0xFF14532D), "Qty", 100),
        IndianVegVisual("Methi", "Fenugreek", "🌿", Color(0xFFECFCCB), Color(0xFF365314), "Qty", 100),
        IndianVegVisual("Kothimbir", "Coriander", "🌿", Color(0xFFD1FAE5), Color(0xFF065F46), "Qty", 100),
        IndianVegVisual("Pudina", "Mint", "🌿", Color(0xFFD1FAE5), Color(0xFF047857), "Qty", 100),
        IndianVegVisual("Shepu", "Dill Leaves", "🌿", Color(0xFFECFCCB), Color(0xFF3F6212), "Qty", 100),
        IndianVegVisual("Lal Bhaji", "Red Amaranth", "🥬", Color(0xFFFEE2E2), Color(0xFFBE185D), "Qty", 100)
    )

    private val aliasMap: Map<String, IndianVegVisual> = buildMap {
        commonIndianVegetables.forEach { v ->
            put(v.name.lowercase(Locale.US), v)
            v.localName.split("/", ",", "•").forEach { part ->
                val clean = part.trim().lowercase(Locale.US)
                if (clean.isNotEmpty() && !containsKey(clean)) put(clean, v)
            }
        }
        put("tamatar", commonIndianVegetables[3])
        put("potato", commonIndianVegetables[4])
        put("aloo", commonIndianVegetables[4])
        put("onion", commonIndianVegetables[5])
        put("pyaz", commonIndianVegetables[5])
        put("brinjal", commonIndianVegetables[6])
        put("baingan", commonIndianVegetables[6])
        put("lauki", commonIndianVegetables[7])
        put("dudhi", commonIndianVegetables[7])
        put("karela", commonIndianVegetables[9])
        put("mirchi", commonIndianVegetables[11])
        put("chilli", commonIndianVegetables[11])
        put("capsicum", commonIndianVegetables[12])
        put("bhindi", commonIndianVegetables[0])
        put("lady finger", commonIndianVegetables[0])
        put("cauliflower", commonIndianVegetables[2])
        put("gobhi", commonIndianVegetables[2])
        put("dhaniya", commonIndianVegetables[38])
        put("coriander", commonIndianVegetables[38])
        put("adrak", commonIndianVegetables[32])
        put("lahsun", commonIndianVegetables[31])
        put("mooli", commonIndianVegetables[34])
    }

    fun visualFor(name: String): IndianVegVisual {
        val clean = name.trim()
        val lower = clean.lowercase(Locale.US)
        aliasMap[lower]?.let { return it }
        commonIndianVegetables.firstOrNull {
            lower.contains(it.name.lowercase(Locale.US)) || it.name.lowercase(Locale.US).contains(lower)
        }?.let { return it }
        return IndianVegVisual(
            name = clean.ifBlank { "Vegetable" },
            localName = "",
            picture = "🥬",
            bgColor = Color(0xFFE0E7FF),
            accentColor = MandiColors.Primary
        )
    }
}

@Composable
fun VisualSearchBar(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier
) {
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        placeholder = { Text(placeholder, fontSize = 14.sp) },
        leadingIcon = { Icon(Icons.Default.Search, contentDescription = null, tint = MandiColors.Primary) },
        trailingIcon = {
            if (value.isNotEmpty()) {
                IconButton(onClick = { onValueChange("") }) {
                    Icon(Icons.Default.Clear, contentDescription = "Clear")
                }
            }
        },
        singleLine = true,
        shape = RoundedCornerShape(14.dp),
        colors = OutlinedTextFieldDefaults.colors(
            focusedContainerColor = Color.White,
            unfocusedContainerColor = Color.White,
            focusedBorderColor = MandiColors.Primary,
            unfocusedBorderColor = MandiColors.Border
        ),
        modifier = modifier.fillMaxWidth()
    )
}

/**
 * 3-column square (~20mm x 20mm) alphabetically sorted name block grid.
 */
@Composable
fun NameSquareGrid(
    names: List<String>,
    searchQuery: String,
    selectedName: String,
    accentColor: Color,
    softBgColor: Color,
    addNewLabel: String,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val sortedFiltered = remember(names, searchQuery) {
        val q = searchQuery.trim().lowercase(Locale.US)
        names
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .distinctBy { it.lowercase(Locale.US) }
            .sortedBy { it.lowercase(Locale.US) }
            .filter { q.isEmpty() || it.lowercase(Locale.US).contains(q) }
    }

    val typed = searchQuery.trim()
    val exactExists = typed.isNotEmpty() && sortedFiltered.any { it.equals(typed, ignoreCase = true) }

    LazyVerticalGrid(
        columns = GridCells.Fixed(3),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(bottom = 16.dp),
        modifier = modifier.fillMaxSize()
    ) {
        if (typed.isNotEmpty() && !exactExists) {
            item(key = "__add_new__") {
                Card(
                    shape = RoundedCornerShape(14.dp),
                    colors = CardDefaults.cardColors(containerColor = MandiColors.EmeraldSoft),
                    border = BorderStroke(1.5.dp, MandiColors.Emerald),
                    modifier = Modifier
                        .fillMaxWidth()
                        .aspectRatio(1f)
                        .clickable { onSelect(typed) }
                ) {
                    Column(
                        modifier = Modifier.fillMaxSize().padding(8.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center
                    ) {
                        Icon(Icons.Default.AddCircleOutline, contentDescription = null, tint = MandiColors.Emerald, modifier = Modifier.size(28.dp))
                        Spacer(Modifier.height(4.dp))
                        Text(
                            text = "$addNewLabel\n\"$typed\"",
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.ExtraBold,
                            color = MandiColors.Emerald,
                            textAlign = TextAlign.Center,
                            maxLines = 3,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        }

        items(sortedFiltered, key = { it.lowercase(Locale.US) }) { name ->
            val isSelected = name.equals(selectedName.trim(), ignoreCase = true)
            val initials = name.trim()
                .split(Regex("\\s+"))
                .filter { it.isNotBlank() }
                .joinToString("") { it.take(1).uppercase(Locale.US) }
                .ifBlank { "?" }
            val initialsFontSize = when {
                initials.length >= 5 -> 9.5.sp
                initials.length == 4 -> 11.sp
                initials.length == 3 -> 12.sp
                else -> 14.sp
            }
            Card(
                shape = RoundedCornerShape(14.dp),
                colors = CardDefaults.cardColors(containerColor = if (isSelected) softBgColor else Color.White),
                border = BorderStroke(if (isSelected) 2.dp else 1.dp, if (isSelected) accentColor else MandiColors.Divider),
                elevation = CardDefaults.cardElevation(defaultElevation = if (isSelected) 3.dp else 1.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(1f)
                    .clickable { onSelect(name) }
            ) {
                Column(
                    modifier = Modifier.fillMaxSize().padding(8.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center
                ) {
                    Box(
                        modifier = Modifier
                            .size(36.dp)
                            .clip(CircleShape)
                            .background(if (isSelected) accentColor else softBgColor),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = initials,
                            fontSize = initialsFontSize,
                            fontWeight = FontWeight.ExtraBold,
                            maxLines = 1,
                            color = if (isSelected) Color.White else accentColor
                        )
                    }
                    Spacer(Modifier.height(6.dp))
                    Text(
                        text = name,
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = MandiColors.Text,
                        textAlign = TextAlign.Center,
                        maxLines = 2,
                        lineHeight = 15.sp,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }
    }
}

@Composable
fun VegAvatar(
    visual: IndianVegVisual,
    imagePathOrIcon: String = "",
    size: Dp = 48.dp
) {
    val cleanIcon = imagePathOrIcon.trim()
    val bitmap = remember(cleanIcon) {
        if (cleanIcon.startsWith("/")) {
            runCatching {
                val f = File(cleanIcon)
                if (f.exists()) BitmapFactory.decodeFile(f.absolutePath)?.asImageBitmap() else null
            }.getOrNull()
        } else null
    }
    Box(
        modifier = Modifier
            .size(size)
            .clip(CircleShape)
            .background(visual.bgColor),
        contentAlignment = Alignment.Center
    ) {
        if (bitmap != null) {
            Image(
                bitmap = bitmap,
                contentDescription = visual.name,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize().clip(CircleShape)
            )
        } else {
            val iconText = if (cleanIcon.isNotEmpty() && !cleanIcon.startsWith("/")) cleanIcon else visual.picture
            Text(text = iconText, fontSize = (size.value * 0.58f).sp)
        }
    }
}

/**
 * 3-column visual Indian Vegetable grid with picture + name below.
 */
@Composable
fun VegetablePictureGrid(
    masterVegNames: List<String>,
    searchQuery: String,
    selectedVeg: String,
    usageCounts: Map<String, Int> = emptyMap(),
    masterVegItems: List<VegetableItem> = emptyList(),
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val customByName = remember(masterVegItems) {
        masterVegItems.associateBy { it.name.trim().lowercase(Locale.US) }
    }
    val allItems = remember(masterVegNames, searchQuery, usageCounts, customByName) {
        val mergedNames = (masterVegNames + VegetableCatalog.commonIndianVegetables.map { it.name })
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .distinctBy { it.lowercase(Locale.US) }
            .sortedWith(
                compareByDescending<String> { usageCounts[it.lowercase(Locale.US)] ?: 0 }
                    .thenBy { it.lowercase(Locale.US) }
            )

        val q = searchQuery.trim().lowercase(Locale.US)
        mergedNames.map { n ->
            val base = VegetableCatalog.visualFor(n).copy(name = n)
            val custom = customByName[n.lowercase(Locale.US)]
            if (custom != null) {
                base.copy(
                    localName = custom.localName.ifBlank { base.localName },
                    picture = custom.imageIcon.ifBlank { base.picture }
                )
            } else base
        }.filter {
            q.isEmpty() ||
                it.name.lowercase(Locale.US).contains(q) ||
                it.localName.lowercase(Locale.US).contains(q)
        }
    }

    val typed = searchQuery.trim()
    val exactExists = typed.isNotEmpty() && allItems.any { it.name.equals(typed, ignoreCase = true) }

    LazyVerticalGrid(
        columns = GridCells.Fixed(3),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(bottom = 16.dp),
        modifier = modifier.fillMaxSize()
    ) {
        if (typed.isNotEmpty() && !exactExists) {
            item(key = "__add_veg__") {
                Card(
                    shape = RoundedCornerShape(14.dp),
                    colors = CardDefaults.cardColors(containerColor = MandiColors.EmeraldSoft),
                    border = BorderStroke(1.5.dp, MandiColors.Emerald),
                    modifier = Modifier
                        .fillMaxWidth()
                        .aspectRatio(0.95f)
                        .clickable { onSelect(typed) }
                ) {
                    Column(
                        modifier = Modifier.fillMaxSize().padding(8.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center
                    ) {
                        Icon(Icons.Default.AddCircleOutline, contentDescription = null, tint = MandiColors.Emerald, modifier = Modifier.size(30.dp))
                        Spacer(Modifier.height(4.dp))
                        Text(
                            text = "+ Add\n\"$typed\"",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.ExtraBold,
                            color = MandiColors.Emerald,
                            textAlign = TextAlign.Center,
                            maxLines = 2
                        )
                    }
                }
            }
        }

        items(allItems, key = { it.name.lowercase(Locale.US) }) { veg ->
            val isSelected = veg.name.equals(selectedVeg.trim(), ignoreCase = true)
            Card(
                shape = RoundedCornerShape(14.dp),
                colors = CardDefaults.cardColors(containerColor = if (isSelected) veg.bgColor else Color.White),
                border = BorderStroke(if (isSelected) 2.dp else 1.dp, if (isSelected) veg.accentColor else MandiColors.Divider),
                elevation = CardDefaults.cardElevation(defaultElevation = if (isSelected) 3.dp else 1.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(0.95f)
                    .clickable { onSelect(veg.name) }
            ) {
                Column(
                    modifier = Modifier.fillMaxSize().padding(6.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center
                ) {
                    VegAvatar(
                        visual = veg,
                        imagePathOrIcon = veg.picture,
                        size = 48.dp
                    )
                    Spacer(Modifier.height(5.dp))
                    Text(
                        text = veg.name,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = MandiColors.Text,
                        textAlign = TextAlign.Center,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    if (veg.localName.isNotEmpty() && !veg.localName.equals(veg.name, ignoreCase = true)) {
                        Text(
                            text = veg.localName,
                            fontSize = 10.sp,
                            color = MandiColors.TextSub,
                            textAlign = TextAlign.Center,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        }
    }
}
