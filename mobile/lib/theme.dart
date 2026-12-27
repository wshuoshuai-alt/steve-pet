import 'package:flutter/material.dart';

// 浅色（羊皮纸）基准色：仅作为 AppPalette.light 的来源与极端兜底，页面里不要再直接引用这些常量。
const Color kPaper = Color(0xFFF4ECD8);
const Color kPaperDark = Color(0xFFE9DAB8);
const Color kInk = Color(0xFF3D2C1B);
const Color kInkSoft = Color(0xFF7B6449);
const Color kGreen = Color(0xFF2E9E8F);
const Color kGreenDark = Color(0xFF1C6A60);
const Color kGreenSoft = Color(0xFFD8F0EA);
const Color kWood = Color(0xFFC2905A);
const Color kDanger = Color(0xFFB3452F);
const Color kHeart = Color(0xFFD94C43);
const Color kHunger = Color(0xFFD98C3F);

/// 语义色板：浅色 = 原羊皮纸配色，深色 = 暖棕暗色（跟随系统切换）。
/// 页面里统一用 `context.pal.xxx` 取色，系统深浅色变化时依赖 Theme 自动重建。
@immutable
class AppPalette extends ThemeExtension<AppPalette> {
  const AppPalette({
    required this.scaffold,
    required this.appBar,
    required this.onAppBar,
    required this.paper,
    required this.paperDark,
    required this.inset,
    required this.ink,
    required this.inkSoft,
    required this.green,
    required this.greenDark,
    required this.greenSoft,
    required this.wood,
    required this.danger,
    required this.heart,
    required this.hunger,
    required this.cardBorder,
    required this.borderSoft,
    required this.divider,
  });

  final Color scaffold;
  final Color appBar;
  final Color onAppBar;
  final Color paper;
  final Color paperDark;
  /// 物体格子/输入框等嵌在卡片里的浅一档底色。
  final Color inset;
  final Color ink;
  final Color inkSoft;
  final Color green;
  final Color greenDark;
  final Color greenSoft;
  final Color wood;
  final Color danger;
  final Color heart;
  final Color hunger;
  final Color cardBorder;
  final Color borderSoft;
  final Color divider;

  static const AppPalette light = AppPalette(
    scaffold: Color(0xFFF1E6CF),
    appBar: Color(0xFFE2BD86),
    onAppBar: kInk,
    paper: kPaper,
    paperDark: kPaperDark,
    inset: Color(0xFFFBF5E7),
    ink: kInk,
    inkSoft: kInkSoft,
    green: kGreen,
    greenDark: kGreenDark,
    greenSoft: kGreenSoft,
    wood: kWood,
    danger: kDanger,
    heart: kHeart,
    hunger: kHunger,
    cardBorder: Color(0x337E5E3C),
    borderSoft: Color(0x267E5E3C),
    divider: Color(0x227E5E3C),
  );

  static const AppPalette dark = AppPalette(
    scaffold: Color(0xFF15110D),
    appBar: Color(0xFF231C15),
    onAppBar: Color(0xFFF2E7D4),
    paper: Color(0xFF211B14),
    paperDark: Color(0xFF2C251C),
    inset: Color(0xFF2B241B),
    ink: Color(0xFFF2E7D4),
    inkSoft: Color(0xFFB6A489),
    green: Color(0xFF52C4B2),
    greenDark: Color(0xFF8AE4D5),
    greenSoft: Color(0xFF1F3B36),
    wood: Color(0xFFD9A873),
    danger: Color(0xFFE88069),
    heart: Color(0xFFE96C62),
    hunger: Color(0xFFE4A25B),
    cardBorder: Color(0xFF3B3127),
    borderSoft: Color(0xFF342C22),
    divider: Color(0xFF332B22),
  );

  static AppPalette of(BuildContext context) {
    return Theme.of(context).extension<AppPalette>() ?? light;
  }

  @override
  AppPalette copyWith({
    Color? scaffold,
    Color? appBar,
    Color? onAppBar,
    Color? paper,
    Color? paperDark,
    Color? inset,
    Color? ink,
    Color? inkSoft,
    Color? green,
    Color? greenDark,
    Color? greenSoft,
    Color? wood,
    Color? danger,
    Color? heart,
    Color? hunger,
    Color? cardBorder,
    Color? borderSoft,
    Color? divider,
  }) {
    return AppPalette(
      scaffold: scaffold ?? this.scaffold,
      appBar: appBar ?? this.appBar,
      onAppBar: onAppBar ?? this.onAppBar,
      paper: paper ?? this.paper,
      paperDark: paperDark ?? this.paperDark,
      inset: inset ?? this.inset,
      ink: ink ?? this.ink,
      inkSoft: inkSoft ?? this.inkSoft,
      green: green ?? this.green,
      greenDark: greenDark ?? this.greenDark,
      greenSoft: greenSoft ?? this.greenSoft,
      wood: wood ?? this.wood,
      danger: danger ?? this.danger,
      heart: heart ?? this.heart,
      hunger: hunger ?? this.hunger,
      cardBorder: cardBorder ?? this.cardBorder,
      borderSoft: borderSoft ?? this.borderSoft,
      divider: divider ?? this.divider,
    );
  }

  @override
  AppPalette lerp(ThemeExtension<AppPalette>? other, double t) {
    if (other is! AppPalette) return this;
    return AppPalette(
      scaffold: Color.lerp(scaffold, other.scaffold, t)!,
      appBar: Color.lerp(appBar, other.appBar, t)!,
      onAppBar: Color.lerp(onAppBar, other.onAppBar, t)!,
      paper: Color.lerp(paper, other.paper, t)!,
      paperDark: Color.lerp(paperDark, other.paperDark, t)!,
      inset: Color.lerp(inset, other.inset, t)!,
      ink: Color.lerp(ink, other.ink, t)!,
      inkSoft: Color.lerp(inkSoft, other.inkSoft, t)!,
      green: Color.lerp(green, other.green, t)!,
      greenDark: Color.lerp(greenDark, other.greenDark, t)!,
      greenSoft: Color.lerp(greenSoft, other.greenSoft, t)!,
      wood: Color.lerp(wood, other.wood, t)!,
      danger: Color.lerp(danger, other.danger, t)!,
      heart: Color.lerp(heart, other.heart, t)!,
      hunger: Color.lerp(hunger, other.hunger, t)!,
      cardBorder: Color.lerp(cardBorder, other.cardBorder, t)!,
      borderSoft: Color.lerp(borderSoft, other.borderSoft, t)!,
      divider: Color.lerp(divider, other.divider, t)!,
    );
  }
}

extension AppPaletteContext on BuildContext {
  AppPalette get pal => AppPalette.of(this);
}

ThemeData buildAppTheme(Brightness brightness) {
  final pal = brightness == Brightness.dark ? AppPalette.dark : AppPalette.light;
  final scheme = ColorScheme.fromSeed(
    seedColor: pal.green,
    brightness: brightness,
  ).copyWith(
    primary: pal.green,
    onPrimary: Colors.white,
    secondary: pal.wood,
    surface: pal.paper,
    onSurface: pal.ink,
  );
  return ThemeData(
    useMaterial3: true,
    brightness: brightness,
    colorScheme: scheme,
    scaffoldBackgroundColor: pal.scaffold,
    extensions: [pal],
    appBarTheme: AppBarTheme(
      backgroundColor: pal.appBar,
      foregroundColor: pal.onAppBar,
      elevation: 0,
      centerTitle: false,
    ),
    cardTheme: CardThemeData(
      color: pal.paper,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: BorderSide(color: pal.cardBorder),
      ),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: pal.paper,
      indicatorColor: pal.greenSoft,
      labelTextStyle: WidgetStateProperty.all(TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: pal.ink)),
      iconTheme: WidgetStateProperty.resolveWith((states) {
        final selected = states.contains(WidgetState.selected);
        return IconThemeData(color: selected ? pal.greenDark : pal.inkSoft);
      }),
    ),
    snackBarTheme: const SnackBarThemeData(behavior: SnackBarBehavior.floating),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: pal.inset,
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
      isDense: true,
    ),
    dividerTheme: DividerThemeData(color: pal.divider, thickness: 1),
    dialogTheme: DialogThemeData(backgroundColor: pal.paper),
    bottomSheetTheme: BottomSheetThemeData(backgroundColor: pal.paper),
  );
}