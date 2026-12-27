import 'package:flutter/material.dart';

import '../data/catalog.dart';
import '../sync/connection_log.dart';
import '../sync/sync_client.dart';
import '../theme.dart';
import '../widgets/common.dart';
import '../widgets/monitor_panel.dart';
import '../widgets/steve_renderer.dart';
import '../widgets/sync_sheets.dart';

class HomePage extends StatefulWidget {
  const HomePage({super.key, required this.client});

  final SyncClient client;

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  @override
  void initState() {
    super.initState();
    widget.client.addListener(_onClientChanged);
  }

  void _onClientChanged() {
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    widget.client.removeListener(_onClientChanged);
    super.dispose();
  }

  /// 快捷互动优先读桌面快照里的实时清单（老版本桌面没有该字段时回落到打包时的静态目录）。
  List<InteractionInfo> _interactions(Map<String, dynamic>? snapshot) {
    final raw = snapshot?['interactions'];
    if (raw is List && raw.isNotEmpty) {
      final parsed = raw
          .whereType<Map>()
          .map((entry) => InteractionInfo.fromJson(Map<String, dynamic>.from(entry)))
          .where((entry) => entry.id.isNotEmpty)
          .toList();
      if (parsed.isNotEmpty) return parsed;
    }
    return Catalog.instance.interactions;
  }

  /// 桌面「动作」菜单的 32 个动作（同步快照 actions 字段，按 6 个分组展示）。
  List<PetActionInfo> _actions(Map<String, dynamic>? snapshot) {
    final raw = snapshot?['actions'];
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map((entry) => PetActionInfo.fromJson(Map<String, dynamic>.from(entry)))
        .where((entry) => entry.id.isNotEmpty)
        .toList();
  }

  @override
  Widget build(BuildContext context) {
    final snapshot = widget.client.snapshot;
    final profile = (snapshot?['profile'] as Map?)?.cast<String, dynamic>() ?? const <String, dynamic>{};
    final stats = (snapshot?['stats'] as Map?)?.cast<String, dynamic>() ?? const <String, dynamic>{};
    final survival = (snapshot?['survival'] as Map?)?.cast<String, dynamic>();
    final office = (snapshot?['office'] as Map?)?.cast<String, dynamic>();
    final officeMode = office?['mode'] as String? ?? 'default';
    final officeActive = office?['active'] == true || officeMode == 'office';
    final gameMode = officeMode == 'game';
    final interactions = _interactions(snapshot);
    final actions = _actions(snapshot);

    if (snapshot == null) {
      return const EmptyHint('还没有收到电脑端的数据。\n确保电脑上 StevePet 已打开，并且手机和电脑连的是同一个 Wi-Fi。', icon: Icons.wifi_tethering);
    }

    return ListView(
      padding: const EdgeInsets.fromLTRB(14, 10, 14, 28),
      children: [
        _ConnectionBanner(client: widget.client),
        const SizedBox(height: 10),
        InfoCard(
          padding: const EdgeInsets.fromLTRB(14, 12, 14, 16),
          child: Column(
            children: [
              // 实时 3D 渲染：镜像桌面端的动作、手持物、副手与盔甲（办公模式只留头）。
              SteveRenderer(client: widget.client, size: 176),
              const SizedBox(height: 6),
              Text(
                profile['displayName'] as String? ?? '史蒂夫',
                style: TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: context.pal.ink),
              ),
              const SizedBox(height: 2),
              Text(
                profile['title'] as String? ?? '方块世界居民',
                style: TextStyle(fontSize: 13, color: context.pal.greenDark, fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 6),
              if (profile['personality'] is List && (profile['personality'] as List).isNotEmpty)
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  alignment: WrapAlignment.center,
                  children: [
                    for (final trait in (profile['personality'] as List).whereType<String>())
                      ChipBadge(trait, color: context.pal.wood),
                  ],
                ),
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                alignment: WrapAlignment.center,
                children: [
                  _MiniStat(icon: '💚', label: '好感', value: '${stats['affection'] ?? 0}'),
                  _MiniStat(icon: '😊', label: '心情', value: '${stats['mood'] ?? 0}'),
                  _MiniStat(icon: '👋', label: '今日互动', value: '${stats['todayInteractions'] ?? 0}'),
                  _MiniStat(icon: '⏳', label: '陪伴', value: '${stats['companionMinutes'] ?? 0} 分钟'),
                ],
              ),
            ],
          ),
        ),
        const SectionTitle('桌面模式'),
        InfoCard(
          padding: const EdgeInsets.fromLTRB(14, 10, 8, 10),
          child: Row(
            children: [
              Icon(officeActive ? Icons.work_outline : (gameMode ? Icons.sports_esports_outlined : Icons.desktop_windows_outlined), size: 24, color: context.pal.greenDark),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      officeActive ? '办公模式' : (gameMode ? '游戏模式' : '默认模式'),
                      style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: context.pal.ink),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      gameMode
                          ? '游戏模式由电脑自动识别控制，退出游戏后自动恢复'
                          : officeActive
                              ? '史蒂夫只露出脑袋陪你工作；关闭开关切回默认模式'
                              : '史蒂夫在电脑桌面上正常活动；打开开关进入办公模式',
                      style: TextStyle(fontSize: 12, color: context.pal.inkSoft, height: 1.35),
                    ),
                  ],
                ),
              ),
              Switch(
                value: officeActive,
                onChanged: gameMode ? null : (value) => widget.client.sendCommand({'op': 'office-mode', 'active': value}),
              ),
            ],
          ),
        ),
        const SectionTitle('生存状态'),
        InfoCard(
          child: survival == null
              ? Text('等待电脑端同步生存数值…', style: TextStyle(color: context.pal.inkSoft))
              : _SurvivalView(survival: survival),
        ),
        const SectionTitle('快捷互动'),
        InfoCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final interaction in interactions)
                    FilledButton.tonalIcon(
                      onPressed: () => widget.client.sendCommand({'op': 'interact', 'id': interaction.id}),
                      icon: Text(interaction.emoji, style: const TextStyle(fontSize: 16)),
                      label: Text(interaction.label),
                    ),
                ],
              ),
              const SizedBox(height: 8),
              Text(
                officeActive ? '办公模式下史蒂夫只会露出脑袋，互动动作等切回默认模式再播放。' : '手机上点的互动和动作会立刻同步到电脑，史蒂夫在桌面上也会跟着做。',
                style: TextStyle(fontSize: 12, color: context.pal.inkSoft, height: 1.5),
              ),
            ],
          ),
        ),
        const SectionTitle('存档监控'),
        MonitorPanel(client: widget.client),
        if (actions.isNotEmpty) ...[
          const SectionTitle('动作'),
          for (final group in _groupActions(actions).entries) ...[
            Padding(
              padding: const EdgeInsets.fromLTRB(4, 2, 4, 6),
              child: Text(group.key, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: context.pal.inkSoft)),
            ),
            InfoCard(
              padding: const EdgeInsets.all(10),
              child: Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final action in group.value)
                    FilledButton.tonal(
                      onPressed: officeActive
                          ? null
                          : () => widget.client.sendCommand({'op': 'pet-action', 'id': action.id}),
                      child: Text(action.label),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 6),
          ],
        ],
      ],
    );
  }

  /// 按桌面端 group 分组（保持桌面下发的顺序：互动 / 情绪 / 整活 / 活力 / 休息 / 工作）。
  Map<String, List<PetActionInfo>> _groupActions(List<PetActionInfo> actions) {
    final grouped = <String, List<PetActionInfo>>{};
    for (final action in actions) {
      grouped.putIfAbsent(action.group, () => []).add(action);
    }
    return grouped;
  }
}

class _ConnectionBanner extends StatelessWidget {
  const _ConnectionBanner({required this.client});

  final SyncClient client;

  @override
  Widget build(BuildContext context) {
    final pal = context.pal;
    final connected = client.status == SyncStatus.connected;
    final serverName = client.snapshot?['serverName'] as String? ?? client.pairing?.name ?? '电脑';
    final color = connected ? pal.green : (client.status == SyncStatus.connecting ? pal.wood : pal.danger);
    final pending = client.pendingCount;
    final offlineFor = connected ? null : client.offlineDuration;
    final summary = !connected && offlineFor != null && client.status != SyncStatus.pairingInvalid
        ? '离线 ${formatDurationZh(offlineFor)} · $serverName'
        : '${client.statusLabel} · $serverName';
    final reason = !connected &&
            (client.status == SyncStatus.offline || client.status == SyncStatus.pairingInvalid) &&
            client.lastDisconnectReason != null
        ? '断开原因：${connReasonLabel(client.lastDisconnectReason)}'
        : null;
    return Material(
      color: color.withValues(alpha: 0.1),
      borderRadius: BorderRadius.circular(12),
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        // 点状态条 → 连接诊断（当前 IP / 最近错误 / 最后同步时间 / 一键重连）。
        onTap: () => showConnectionDiagnostics(context, client),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: color.withValues(alpha: 0.3)),
          ),
          child: Row(
            children: [
              Icon(connected ? Icons.wifi : Icons.wifi_off, size: 18, color: color),
              const SizedBox(width: 8),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      summary,
                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: color),
                      overflow: TextOverflow.ellipsis,
                    ),
                    if (reason != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Text(
                          reason,
                          style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w600, color: color),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                  ],
                ),
              ),
              if (pending > 0)
                InkWell(
                  borderRadius: BorderRadius.circular(8),
                  // 点排队计数 → 排队列表，可撤销单条 / 全部清空。
                  onTap: () => showQueueSheet(context, client),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
                    child: Text(
                      '排队 $pending 条',
                      style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: color, decoration: TextDecoration.underline),
                    ),
                  ),
                ),
              if (client.rev > 0) ...[
                const SizedBox(width: 6),
                Text('同步 #${client.rev}', style: TextStyle(fontSize: 11, color: pal.inkSoft)),
              ],
              const SizedBox(width: 2),
              Icon(Icons.chevron_right, size: 18, color: color.withValues(alpha: 0.8)),
            ],
          ),
        ),
      ),
    );
  }
}

class _MiniStat extends StatelessWidget {
  const _MiniStat({required this.icon, required this.label, required this.value});

  final String icon;
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(color: context.pal.greenSoft.withValues(alpha: 0.6), borderRadius: BorderRadius.circular(10)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(icon, style: const TextStyle(fontSize: 13)),
          const SizedBox(width: 4),
          Text('$label ', style: TextStyle(fontSize: 12, color: context.pal.inkSoft)),
          Text(value, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: context.pal.ink)),
        ],
      ),
    );
  }
}

class _SurvivalView extends StatelessWidget {
  const _SurvivalView({required this.survival});

  final Map<String, dynamic> survival;

  double _num(String key, [double fallback = 0]) => (survival[key] as num?)?.toDouble() ?? fallback;

  @override
  Widget build(BuildContext context) {
    final health = _num('health');
    final maxHealth = _num('maxHealth', 20);
    final hunger = _num('hunger');
    final armor = _num('armorPoints');
    final air = _num('air', 300);
    final maxAir = _num('maxAir', 300);
    final dead = survival['dead'] == true;
    final effects = (survival['effects'] as List?)?.whereType<Map>().toList() ?? const [];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (dead)
          Container(
            margin: const EdgeInsets.only(bottom: 10),
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            decoration: BoxDecoration(color: context.pal.danger.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(10)),
            child: Text('史蒂夫倒下了…需要在电脑上等他重生', style: TextStyle(color: context.pal.danger, fontWeight: FontWeight.w700, fontSize: 13)),
          ),
        _VitalBar(label: '生命', icon: '❤️', value: health, max: maxHealth, color: context.pal.heart),
        const SizedBox(height: 8),
        _VitalBar(label: '饥饿', icon: '🍗', value: hunger, max: 20, color: context.pal.hunger),
        const SizedBox(height: 8),
        _VitalBar(label: '护甲', icon: '🛡️', value: armor, max: 20, color: const Color(0xFF6E8CA8)),
        if (air < maxAir || survival['inWater'] == true) ...[
          const SizedBox(height: 8),
          _VitalBar(label: '氧气', icon: '🫧', value: air, max: maxAir, color: const Color(0xFF4A90C2)),
        ],
        const SizedBox(height: 8),
        Wrap(
          spacing: 6,
          runSpacing: 6,
          children: [
            if (survival['inWater'] == true) const ChipBadge('在水中', color: Color(0xFF4A90C2)),
            if (survival['onFire'] == true) ChipBadge('着火', color: context.pal.danger),
            if (survival['inLava'] == true) ChipBadge('岩浆里', color: context.pal.danger),
            for (final effect in effects)
              ChipBadge(
                '${effect['name'] ?? effect['id'] ?? '效果'}${((effect['amplifier'] as num?)?.toInt() ?? 0) > 0 ? ' ${(effect['amplifier'] as num).toInt() + 1}' : ''}',
                color: context.pal.greenDark,
              ),
          ],
        ),
      ],
    );
  }
}

class _VitalBar extends StatelessWidget {
  const _VitalBar({required this.label, required this.icon, required this.value, required this.max, required this.color});

  final String label;
  final String icon;
  final double value;
  final double max;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final ratio = max <= 0 ? 0.0 : (value / max).clamp(0.0, 1.0);
    return Row(
      children: [
        SizedBox(width: 58, child: Text('$icon $label', style: TextStyle(fontSize: 12, color: context.pal.inkSoft, fontWeight: FontWeight.w600))),
        Expanded(
          child: ClipRRect(
            borderRadius: BorderRadius.circular(999),
            child: LinearProgressIndicator(
              value: ratio,
              minHeight: 10,
              backgroundColor: color.withValues(alpha: 0.16),
              valueColor: AlwaysStoppedAnimation<Color>(color),
            ),
          ),
        ),
        const SizedBox(width: 8),
        SizedBox(
          width: 58,
          child: Text('${value.round()} / ${max.round()}', textAlign: TextAlign.right, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: context.pal.ink)),
        ),
      ],
    );
  }
}