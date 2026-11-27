# 从本机 1.20.1 客户端只读提取扩展所需原版贴图。
# 目标目录：src/assets/mc；源 jar 不复制进工程。
$ErrorActionPreference = 'Stop'
$jar = 'C:\Users\wangshuoshuai\AppData\Roaming\.minecraft\versions\1.20.1\1.20.1.jar'
$root = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
$dest = Join-Path $root 'src\assets\mc'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead($jar)

function Copy-Texture([string]$sourcePath, [string]$targetPath) {
  $entry = $zip.GetEntry($sourcePath)
  if (-not $entry) { Write-Warning "missing: $sourcePath"; return }
  $target = Join-Path $dest $targetPath
  $dir = Split-Path -Parent $target
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $target, $true)
}

$blocks = @(
  'white_concrete','orange_concrete','magenta_concrete','light_blue_concrete','yellow_concrete','lime_concrete',
  'pink_concrete','gray_concrete','light_gray_concrete','cyan_concrete','purple_concrete','blue_concrete',
  'brown_concrete','green_concrete','red_concrete','black_concrete',
  'polished_andesite','polished_diorite','polished_granite','polished_deepslate','deepslate_bricks','deepslate_tiles',
  'smooth_stone','cut_sandstone','chiseled_sandstone','red_nether_bricks',
  'purpur_block','purpur_pillar','purpur_pillar_top','end_stone_bricks','prismarine_bricks','dark_prismarine',
  'oak_door_top','oak_door_bottom','spruce_door_top','spruce_door_bottom','iron_door_top','iron_door_bottom',
  'farmland','farmland_moist',
  'anvil','anvil_top','chipped_anvil_top','damaged_anvil_top',
  'enchanting_table_top','enchanting_table_side','enchanting_table_bottom',
  'brewing_stand','brewing_stand_base',
  'loom_top','loom_side','loom_front','loom_bottom',
  'campfire_log','campfire_log_lit','campfire_fire'
)
for ($i = 0; $i -le 7; $i++) { $blocks += "wheat_stage$i" }
for ($i = 0; $i -le 3; $i++) { $blocks += "carrots_stage$i"; $blocks += "potatoes_stage$i"; $blocks += "beetroots_stage$i" }
foreach ($name in $blocks) { Copy-Texture "assets/minecraft/textures/block/$name.png" "block/$name.png" }

$items = @(
  'wooden_hoe','stone_hoe','iron_hoe','golden_hoe','diamond_hoe','netherite_hoe',
  'wheat_seeds','beetroot_seeds','pumpkin_seeds','melon_seeds','wheat','beetroot',
  'bone','book','iron_ingot','string','stick','coal','oak_door','spruce_door','iron_door',
  'spawn_egg','spawn_egg_overlay','potion'
)
foreach ($name in $items) { Copy-Texture "assets/minecraft/textures/item/$name.png" "item/$name.png" }

$entities = @(
  'wolf/wolf','wolf/wolf_tame','wolf/wolf_collar','wolf/wolf_angry',
  'cat/red','cat/tabby','cat/black','cat/calico','cat/cat_collar'
)
foreach ($name in $entities) { Copy-Texture "assets/minecraft/textures/entity/$name.png" "entity/$name.png" }

$particles = @('heart','flame','big_smoke_0','big_smoke_3','enchanted_hit','bubble','note','glitter_0','critical_hit')
foreach ($name in $particles) { Copy-Texture "assets/minecraft/textures/particle/$name.png" "particle/$name.png" }

$zip.Dispose()
Write-Output 'expansion textures extracted.'

