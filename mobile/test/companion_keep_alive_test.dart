import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:steve_pet_mobile/data/catalog.dart';
import 'package:steve_pet_mobile/main.dart';
import 'package:steve_pet_mobile/pages/companion_page.dart';
import 'package:steve_pet_mobile/services/keep_alive.dart';
import 'package:steve_pet_mobile/sync/sync_client.dart';
import 'package:steve_pet_mobile/theme.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const channel = MethodChannel('stevepet/native');
  final calls = <MethodCall>[];
  var batteryIgnored = false;

  setUp(() {
    calls.clear();
    batteryIgnored = false;
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(channel, (call) async {
      calls.add(call);
      switch (call.method) {
        case 'isIgnoringBatteryOptimizations':
          return batteryIgnored;
        case 'openBatterySettings':
          return null;
        case 'openAppSettings':
          return null;
        case 'moveTaskToBack':
          return true;
        case 'setKeepAlive':
          return true;
        case 'getNotificationPermissionStatus':
          return true;
        case 'requestNotificationPermission':
          return true;
        default:
          return null;
      }
    });
  });

  tearDown(() {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(channel, null);
  });

  Future<SharedPreferences> pumpCompanion(WidgetTester tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    SharedPreferences.setMockInitialValues({});
    final prefs = await SharedPreferences.getInstance();
    final client = SyncClient()
      ..snapshot = <String, dynamic>{
        'companion': <String, dynamic>{},
        'alarms': <String, dynamic>{'alarms': <dynamic>[], 'countdown': null},
        'anniversaries': <dynamic>[],
        'reminders': <dynamic>[],
        'cards': <dynamic>[],
        'notices': <dynamic>[],
      };
    final granted = ValueNotifier<bool?>(true);
    addTearDown(granted.dispose);

    await tester.pumpWidget(MaterialApp(
      theme: buildAppTheme(Brightness.light),
      home: Scaffold(
        body: CompanionPage(client: client, notificationGranted: granted, prefs: prefs),
      ),
    ));
    await tester.pump(const Duration(milliseconds: 50));
    addTearDown(() async {
      await tester.pumpWidget(const SizedBox());
      client.dispose();
    });
    return prefs;
  }

  testWidgets('keep-alive switch + battery settings guidance', (tester) async {
    final prefs = await pumpCompanion(tester);

    expect(find.text('后台保活'), findsOneWidget);
    expect(find.text('息屏 / 切后台保持连接'), findsOneWidget);
    expect(find.text('尚未允许后台耗电'), findsOneWidget);
    expect(find.text('允许无限制耗电'), findsNothing);
    expect(calls.any((c) => c.method == 'isIgnoringBatteryOptimizations'), isTrue);

    // 关闭开关：写入偏好并通知原生停止前台服务。
    final switchFinder = find.byType(Switch).first;
    expect(tester.widget<Switch>(switchFinder).value, isTrue);
    await tester.tap(switchFinder);
    await tester.pump(const Duration(milliseconds: 80));
    expect(prefs.getBool(kKeepAlivePref), isFalse);
    expect(
      calls.where((c) => c.method == 'setKeepAlive').last.arguments,
      containsPair('enabled', false),
    );
    expect(find.textContaining('已关闭：不常驻后台'), findsOneWidget);
    // 关闭保活后仍保留电池设置入口。
    expect(find.text('尚未允许后台耗电'), findsOneWidget);

    // 重新开启：写入偏好并通知原生启动前台服务；未允许后台耗电时弹出引导。
    await tester.tap(find.byType(Switch).first);
    await tester.pump(const Duration(milliseconds: 300));
    expect(prefs.getBool(kKeepAlivePref), isTrue);
    expect(
      calls.where((c) => c.method == 'setKeepAlive').last.arguments,
      containsPair('enabled', true),
    );
    expect(find.text('设置允许后台耗电'), findsOneWidget);

    // 引导弹窗点「去电池设置」才打开系统电池设置页。
    expect(calls.any((c) => c.method == 'openBatterySettings'), isFalse);
    await tester.tap(find.widgetWithText(FilledButton, '去电池设置').last);
    await tester.pump(const Duration(milliseconds: 350));
    expect(calls.any((c) => c.method == 'openBatterySettings'), isTrue);
  });

  testWidgets('allowed battery shows unrestricted status and close guide', (tester) async {
    batteryIgnored = true;
    await pumpCompanion(tester);

    expect(find.text('已允许后台耗电（无限制耗电）'), findsOneWidget);
    expect(find.text('关闭无限制耗电'), findsOneWidget);
    expect(find.text('去电池设置'), findsNothing);

    await tester.tap(find.text('关闭无限制耗电'));
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('关闭无限制耗电'), findsNWidgets(2)); // 状态按钮 + 弹窗标题
    expect(find.textContaining('把电池策略改为'), findsOneWidget);

    await tester.tap(find.widgetWithText(FilledButton, '去电池设置').last);
    await tester.pump(const Duration(milliseconds: 350));
    expect(calls.any((c) => c.method == 'openBatterySettings'), isTrue);

    // 关闭后台保活开关后，仍能看到「关闭无限制耗电」入口。
    await tester.tap(find.byType(Switch).first);
    await tester.pump(const Duration(milliseconds: 80));
    expect(find.text('已允许后台耗电（无限制耗电）'), findsOneWidget);
    expect(find.text('关闭无限制耗电'), findsOneWidget);
  });

  testWidgets('system back at root moves task to background', (tester) async {
    await tester.runAsync(() => Catalog.load());
    SharedPreferences.setMockInitialValues({});
    final prefs = await SharedPreferences.getInstance();
    final client = SyncClient();
    await tester.pumpWidget(StevePetApp(
      client: client,
      prefs: prefs,
      initialSeenAlerts: const <String>{},
    ));
    await tester.pump(const Duration(milliseconds: 50));

    final handled = await tester.binding.handlePopRoute();
    await tester.pump(const Duration(milliseconds: 20));
    expect(handled, isTrue);
    expect(calls.any((c) => c.method == 'moveTaskToBack'), isTrue);

    await tester.pumpWidget(const SizedBox());
    client.dispose();
  });
}