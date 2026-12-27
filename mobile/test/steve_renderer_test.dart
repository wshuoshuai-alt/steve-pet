import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:steve_pet_mobile/services/pet_mirror.dart';
import 'package:steve_pet_mobile/widgets/steve_renderer.dart';

void main() {
  test('mirrored states cover base states, drink, click reactions and all 32 desktop actions', () {
    expect(kPetActionIds.length, 32);
    expect(kMirroredPetStates.length, 10 + 32);
    for (final id in ['idle', 'eat', 'drink', 'happy', 'mine', 'notify', 'peek', 'place', 'click_hop', 'click_nod', ...kPetActionIds]) {
      expect(mirrorPetState(id), id);
      expect(kMirroredPetStates.contains(id), isTrue);
    }
    // 桌面端其它状态（眨眼/走路/待机小动作）统一回落待机。
    expect(mirrorPetState('blink'), 'idle');
    expect(mirrorPetState('walk'), 'idle');
    expect(mirrorPetState('idle_look'), 'idle');
    expect(mirrorPetState(null), 'idle');
  });

  test('action labels exist for every actionable state', () {
    expect(petStateLabel('drink'), '喝药水');
    expect(petStateLabel('clap'), '鼓掌');
    expect(petStateLabel('heavy_punch'), '蓄力重击');
    expect(petStateLabel('sit'), '盘腿坐地');
    expect(petStateLabel('wave'), '挥手打招呼');
    expect(petStateLabel('bow'), '鞠躬');
    expect(petStateLabel('swim'), '游泳');
    expect(petStateLabel('work_crafting'), '工作台制作');
    expect(petStateLabel('click_hop'), '开心小跳');
    expect(petStateLabel('click_nod'), '点头示意');
  });

  test('buildStevePayload maps snapshot pet / equipment / office into renderer payload', () {
    final payload = buildStevePayload({
      'pet': {'stateId': 'clap', 'durationMs': 2200, 'itemId': 'apple', 'updatedAt': 12345},
      'equipment': {
        'mainHand': {'id': 'diamond_pickaxe', 'count': 1},
        'offhand': null,
        'armor': [
          {'id': 'diamond_helmet', 'count': 1},
          null,
          {'id': 'iron_leggings', 'count': 1},
          null,
        ],
      },
      'office': {'mode': 'office', 'active': true},
    }, const Color(0xFFF4ECD8));

    final state = payload['state'] as Map<String, dynamic>;
    expect(state['id'], 'clap');
    expect(state['durationMs'], 2200);
    expect(state['itemId'], 'apple');
    expect(state['updatedAt'], 12345);

    final equipment = payload['equipment'] as Map<String, dynamic>;
    expect(equipment['mainHand'], 'diamond_pickaxe');
    expect(equipment['offhand'], isNull);
    final armor = equipment['armor'] as List;
    expect(armor.length, 4);
    expect(armor[0], {'id': 'diamond_helmet'});
    expect(armor[1], isNull);
    expect(armor[2], {'id': 'iron_leggings'});
    expect(armor[3], isNull);

    expect(payload['office'], isTrue);
    expect(payload['background'], '#f4ecd8');
  });

  test('buildStevePayload falls back to idle and drops transient fields when snapshot is sparse', () {
    final payload = buildStevePayload({
      'pet': {'stateId': 'walk', 'updatedAt': 7},
      'office': {'mode': 'game', 'active': false},
    }, const Color(0xFF211B14));

    final state = payload['state'] as Map<String, dynamic>;
    expect(state['id'], 'idle');
    expect(state.containsKey('durationMs'), isFalse);
    expect(state.containsKey('itemId'), isFalse);
    expect((payload['equipment'] as Map<String, dynamic>)['armor'], [null, null, null, null]);
    expect(payload['office'], isFalse);
    expect(payload['background'], '#211b14');

    final empty = buildStevePayload(null, const Color(0xFFF4ECD8));
    expect((empty['state'] as Map<String, dynamic>)['id'], 'idle');
    expect((empty['state'] as Map<String, dynamic>)['updatedAt'], 0);
  });
}