import 'package:flutter/material.dart';

import '../data/catalog.dart';
import '../theme.dart';

class PixelIcon extends StatelessWidget {
  const PixelIcon(this.itemId, {super.key, this.size = 36});

  final String? itemId;
  final double size;

  @override
  Widget build(BuildContext context) {
    final icon = Catalog.instance.item(itemId)?.icon;
    if (icon == null) {
      return SizedBox(
        width: size,
        height: size,
        child: Icon(Icons.category_outlined, size: size * 0.7, color: context.pal.inkSoft.withValues(alpha: 0.5)),
      );
    }
    return Image.asset(
      icon,
      width: size,
      height: size,
      filterQuality: FilterQuality.none,
      errorBuilder: (_, __, ___) => SizedBox(
        width: size,
        height: size,
        child: Icon(Icons.category_outlined, size: size * 0.7, color: context.pal.inkSoft.withValues(alpha: 0.5)),
      ),
    );
  }
}

class InfoCard extends StatelessWidget {
  const InfoCard({super.key, required this.child, this.padding = const EdgeInsets.all(14)});

  final Widget child;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    return Card(child: Padding(padding: padding, child: child));
  }
}

class SectionTitle extends StatelessWidget {
  const SectionTitle(this.text, {super.key, this.trailing});

  final String text;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 14, 4, 8),
      child: Row(
        children: [
          Container(width: 4, height: 16, decoration: BoxDecoration(color: context.pal.green, borderRadius: BorderRadius.circular(2))),
          const SizedBox(width: 8),
          Expanded(child: Text(text, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: context.pal.ink))),
          if (trailing != null) trailing!,
        ],
      ),
    );
  }
}

class EmptyHint extends StatelessWidget {
  const EmptyHint(this.text, {super.key, this.icon = Icons.inbox_outlined});

  final String text;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 26, horizontal: 16),
      child: Column(
        children: [
          Icon(icon, size: 36, color: context.pal.inkSoft.withValues(alpha: 0.45)),
          const SizedBox(height: 8),
          Text(text, textAlign: TextAlign.center, style: TextStyle(color: context.pal.inkSoft, fontSize: 13)),
        ],
      ),
    );
  }
}

class ChipBadge extends StatelessWidget {
  const ChipBadge(this.text, {super.key, this.color, this.filled = true});

  final String text;
  final Color? color;
  final bool filled;

  @override
  Widget build(BuildContext context) {
    final c = color ?? context.pal.green;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: filled ? c.withValues(alpha: 0.14) : Colors.transparent,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: c.withValues(alpha: 0.4)),
      ),
      child: Text(text, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: c)),
    );
  }
}