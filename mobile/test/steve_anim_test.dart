import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:steve_pet_mobile/data/catalog.dart';
import 'package:steve_pet_mobile/widgets/steve_frames.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUpAll(() async {
    await Catalog.load();
  });

  testWidgets('SteveAnim follows desktop frame timing and loop rules', (tester) async {
    String asset() {
      final provider = tester.widget<Image>(find.byType(Image)).image;
      final base = provider is ResizeImage ? provider.imageProvider : provider;
      return (base as AssetImage).assetName;
    }

    expect(Catalog.instance.motion['happy']!.frameDurationMs, 120);
    expect(Catalog.instance.motion['happy']!.loop, isFalse);
    expect(Catalog.instance.motion['idle']!.frameDurationMs, 450);

    await tester.pumpWidget(const MaterialApp(home: Scaffold(body: SteveAnim(stateId: 'happy', size: 156))));
    expect(asset(), 'assets/pet/happy-01.png');
    await tester.pump(const Duration(milliseconds: 120));
    expect(asset(), 'assets/pet/happy-02.png');

    // 单次动作：播放到最后一帧后停住，不循环回第 1 帧。
    for (var i = 0; i < 12; i += 1) {
      await tester.pump(const Duration(milliseconds: 120));
    }
    expect(asset(), 'assets/pet/happy-10.png');

    // 切到 idle：从第 1 帧重播，450ms 一帧，循环 8 帧。
    await tester.pumpWidget(const MaterialApp(home: Scaffold(body: SteveAnim(stateId: 'idle', size: 156))));
    expect(asset(), 'assets/pet/idle-01.png');
    await tester.pump(const Duration(milliseconds: 450));
    expect(asset(), 'assets/pet/idle-02.png');
    for (var i = 0; i < 7; i += 1) {
      await tester.pump(const Duration(milliseconds: 450));
    }
    expect(asset(), 'assets/pet/idle-01.png');
  });
}