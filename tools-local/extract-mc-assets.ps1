# 从用户本机安装的《我的世界》客户端里取出原版贴图，供本机桌宠读取。
# 只复制到本工程内部使用，不修改来源文件。
Add-Type -AssemblyName System.IO.Compression.FileSystem

$jar = "D:\你的世界\.minecraft\versions\愚者\愚者.jar"
$out = "C:\Users\wangshuoshuai\Doubao\chats\2026-11-17\new-chat\steve-pet\src\assets\mc"
New-Item -ItemType Directory -Force -Path $out | Out-Null

$blocks = @(
  'grass_block_side','grass_block_top','dirt','coarse_dirt','stone','cobblestone','mossy_cobblestone',
  'stone_bricks','cracked_stone_bricks','mossy_stone_bricks','chiseled_stone_bricks','bricks',
  'sand','red_sand','sandstone','sandstone_top','sandstone_bottom','red_sandstone','red_sandstone_top','red_sandstone_bottom',
  'gravel','oak_planks','spruce_planks','birch_planks','dark_oak_planks','oak_log','oak_log_top','oak_leaves',
  'birch_log','birch_log_top','birch_leaves','bookshelf','crafting_table_top','crafting_table_front','crafting_table_side',
  'furnace_front','furnace_side','furnace_top','glass','white_wool','red_wool','blue_wool','green_wool','black_wool',
  'hay_block_side','hay_block_top','pumpkin_top','pumpkin_side','melon_top','melon_side','netherrack','nether_bricks',
  'soul_sand','glowstone','obsidian','bedrock','tuff','deepslate','calcite','quartz_block_top','quartz_block_side',
  'quartz_block_bottom','quartz_bricks','iron_block','gold_block','diamond_block','emerald_block','lapis_block',
  'copper_block','netherite_block','coal_ore','iron_ore','copper_ore','gold_ore','diamond_ore','emerald_ore',
  'lapis_ore','redstone_ore','snow','ice','packed_ice','blue_ice','clay','terracotta','prismarine','sea_lantern',
  'shroomlight','moss_block','mycelium_side','mycelium_top','podzol_top','podzol_side','crimson_planks','warped_planks',
  'crimson_stem','crimson_stem_top','mangrove_planks','cherry_planks','bamboo_planks','mud_bricks','cut_copper',
  'oxidized_copper','weathered_copper','exposed_copper','amethyst_block','sculk','tnt_side','tnt_top','tnt_bottom',
  'water_still','lava_still','fire_0'
)

$items = @(
  'wooden_pickaxe','stone_pickaxe','iron_pickaxe','golden_pickaxe','diamond_pickaxe','netherite_pickaxe',
  'wooden_axe','stone_axe','iron_axe','diamond_axe','wooden_shovel','stone_shovel','iron_shovel','diamond_shovel',
  'wooden_sword','stone_sword','iron_sword','diamond_sword','flint_and_steel','bucket','water_bucket','lava_bucket',
  'milk_bucket','apple','golden_apple','bread','carrot','potato','baked_potato','beef','cooked_beef','porkchop',
  'cooked_porkchop','mutton','cooked_mutton','chicken','cooked_chicken','salmon','cooked_salmon','cod','tropical_fish',
  'pufferfish','melon_slice','sweet_berries','glow_berries','golden_carrot','rotten_flesh','spider_eye','poisonous_potato',
  'potion','splash_potion','lingering_potion','potion_overlay','experience_bottle','glass_bottle',
  'leather_helmet','leather_chestplate','leather_leggings','leather_boots',
  'chainmail_helmet','chainmail_chestplate','chainmail_leggings','chainmail_boots',
  'iron_helmet','iron_chestplate','iron_leggings','iron_boots',
  'golden_helmet','golden_chestplate','golden_leggings','golden_boots',
  'diamond_helmet','diamond_chestplate','diamond_leggings','diamond_boots',
  'netherite_helmet','netherite_chestplate','netherite_leggings','netherite_boots',
  'turtle_helmet','totem_of_undying'
)

$targets = @()
foreach ($n in $blocks) { $targets += "assets/minecraft/textures/block/$n.png" }
foreach ($n in $items) { $targets += "assets/minecraft/textures/item/$n.png" }
$targets += @(
  'assets/minecraft/textures/entity/player/wide/steve.png',
  'assets/minecraft/textures/entity/bed/red.png',
  'assets/minecraft/textures/misc/enchanted_glint_item.png',
  'assets/minecraft/textures/gui/options_background.png',
  'assets/minecraft/textures/gui/widgets.png',
  'assets/minecraft/textures/gui/icons.png',
  'assets/minecraft/textures/gui/container/inventory.png',
  'assets/minecraft/textures/gui/container/creative_inventory/tab_items.png',
  'assets/minecraft/textures/gui/title/background/panorama_0.png',
  'assets/minecraft/textures/gui/title/background/panorama_1.png',
  'assets/minecraft/textures/gui/title/background/panorama_2.png',
  'assets/minecraft/textures/gui/title/background/panorama_3.png',
  'assets/minecraft/textures/gui/title/background/panorama_4.png',
  'assets/minecraft/textures/font/ascii.png'
)
foreach ($m in @('leather','chainmail','iron','gold','diamond','netherite')) {
  $targets += "assets/minecraft/textures/models/armor/${m}_layer_1.png"
  $targets += "assets/minecraft/textures/models/armor/${m}_layer_2.png"
}
$targets += 'assets/minecraft/textures/models/armor/turtle_layer_1.png'
foreach ($f in 0..15) { $targets += "assets/minecraft/textures/particle/explosion_$f.png" }
foreach ($f in 0..11) { $targets += "assets/minecraft/textures/particle/big_smoke_$f.png" }
$targets += @(
  'assets/minecraft/textures/particle/flame.png',
  'assets/minecraft/textures/particle/lava.png',
  'assets/minecraft/textures/particle/bubble.png'
)
foreach ($f in 0..3) { $targets += "assets/minecraft/textures/particle/splash_$f.png" }
foreach ($e in @('absorption','blindness','fire_resistance','haste','health_boost','hunger','instant_damage','instant_health','invisibility','jump_boost','levitation','luck','mining_fatigue','nausea','night_vision','poison','regeneration','resistance','saturation','slow_falling','slowness','speed','strength','unluck','water_breathing','weakness','wither','glowing','conduit_power','dolphins_grace','darkness','bad_omen','hero_of_the_village')) {
  $targets += "assets/minecraft/textures/mob_effect/$e.png"
}

$zip = [System.IO.Compression.ZipFile]::OpenRead($jar)
$missing = @()
$seen = @{}
foreach ($target in ($targets | Sort-Object -Unique)) {
  $entry = $zip.GetEntry($target)
  if (-not $entry) { $missing += $target; continue }
  $name = Split-Path $target -Leaf
  $sub = ($target -replace "assets/minecraft/textures/", "" ) -replace "/$name", ""
  $destDir = Join-Path $out ($sub -replace "/", "\")
  New-Item -ItemType Directory -Force -Path $destDir | Out-Null
  $dest = Join-Path $destDir $name
  [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $dest, $true)
  $seen[$dest] = $true
}
$zip.Dispose()

# 床物品图标：原版 1.21 客户端不再提供 item/red_bed.png，这里仅从原版床实体贴图裁出正面 16×16 作为物品栏图标，不重绘。
$bedSource = Join-Path $out 'entity\bed\red.png'
if (Test-Path -LiteralPath $bedSource) {
  Add-Type -AssemblyName System.Drawing
  $image = [System.Drawing.Image]::FromFile($bedSource)
  $crop = New-Object System.Drawing.Bitmap 16, 16
  $graphics = [System.Drawing.Graphics]::FromImage($crop)
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
  $graphics.DrawImage($image, (New-Object System.Drawing.Rectangle 0, 0, 16, 16), (New-Object System.Drawing.Rectangle 0, 0, 16, 16), [System.Drawing.GraphicsUnit]::Pixel)
  $graphics.Dispose()
  $image.Dispose()
  $iconDir = Join-Path $out 'item'
  New-Item -ItemType Directory -Force -Path $iconDir | Out-Null
  $crop.Save((Join-Path $iconDir 'red_bed.png'), [System.Drawing.Imaging.ImageFormat]::Png)
  $crop.Dispose()
}

"extracted: " + ($seen.Count) + " textures"
if ($missing.Count) { "missing:"; $missing | ForEach-Object { "  $_" } }
Get-ChildItem -LiteralPath $out -Recurse -File | Measure-Object -Property Length -Sum | ForEach-Object { "total bytes: " + $_.Sum }
