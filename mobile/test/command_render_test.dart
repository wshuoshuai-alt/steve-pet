import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:steve_pet_mobile/efficiency/command_render.dart';

void main() {
  test('renderCommandText replaces values, keeps unknown placeholders and strips hidden ones', () {
    expect(parseCommandFieldNames(r'give @s $(物品) $(数量) $(物品)'), ['物品', '数量']);
    expect(
      renderCommandText(r'give @s $(物品) $(数量)', {'物品': 'apple', '数量': '3'}),
      'give @s apple 3',
    );
    expect(renderCommandText(r'give @s $(物品) $(未知)', {'物品': 'apple'}), r'give @s apple $(未知)');
    // 隐藏字段：占位删掉并清理多余空格；位于开头时连带后面的空格一起删掉。
    expect(
      renderCommandText(r'$(前缀)give @s $(物品) $(数量)', {'物品': 'apple'}, hiddenFields: {'前缀', '数量'}),
      'give @s apple',
    );
  });

  test('commandFieldVisibility handles all/any conditions and hides dependents of hidden sources', () {
    final fields = [
      CommandField(name: '模式', kind: 'list', value: 'a', options: ['a // 普通', 'b // 特殊']),
      CommandField(
        name: '数量',
        kind: 'number',
        value: '5',
        conditions: [CommandCondition(field: '模式', value: 'a')],
      ),
      CommandField(
        name: '额外',
        kind: 'text',
        value: 'x',
        conditionMode: 'any',
        conditions: [CommandCondition(field: '模式', value: 'b'), CommandCondition(field: '数量', value: '9')],
      ),
    ];
    expect(commandFieldVisibility(fields, {'模式': 'a', '数量': '5'}), {'模式': true, '数量': true, '额外': false});
    expect(commandFieldVisibility(fields, {'模式': 'a', '数量': '9'}), {'模式': true, '数量': true, '额外': true});
    expect(commandFieldVisibility(fields, {'模式': 'b'}), {'模式': true, '数量': false, '额外': true});
    // 控制字段自身隐藏时，依赖它的条件一律不成立。
    final chained = [
      ...fields,
      CommandField(
        name: '尾项',
        kind: 'text',
        value: 'y',
        conditions: [CommandCondition(field: '数量', value: '5')],
      ),
    ];
    expect(commandFieldVisibility(chained, {'模式': 'b'})['尾项'], isFalse);
  });

  test('renderCommandWithFields drops hidden placeholders and validates only visible fields', () {
    final fields = [
      CommandField(name: '模式', kind: 'toggle', value: 'on', onText: 'on', offText: 'off'),
      CommandField(
        name: '半径',
        kind: 'number',
        value: '',
        min: 1,
        max: 32,
        conditions: [CommandCondition(field: '模式', value: 'on')],
      ),
    ];
    // 模式=off 时半径隐藏：空值不拦复制，占位被去掉。
    final values = {'模式': 'off', '半径': ''};
    expect(commandFieldIssues(fields, values), isEmpty);
    expect(renderCommandWithFields(r'/fill $(模式) $(半径)', fields, values), '/fill off');

    // 模式=on 时半径可见：空值拦复制，超范围也拦。
    final visibleValues = {'模式': 'on', '半径': ''};
    final issues = commandFieldIssues(fields, visibleValues);
    expect(issues.single.name, '半径');
    expect(issues.single.problem, '还空着');
    expect(commandFieldIssue(fields[1].copyWith(value: '64')), '不能大于 32');
    expect(commandFieldIssue(fields[1].copyWith(value: '8')), isNull);
  });

  test('commandValuesForCopy only sends visible fields', () {
    final fields = [
      CommandField(name: '开关', kind: 'toggle', value: 'true', onText: 'true', offText: 'false'),
      CommandField(
        name: '文本',
        kind: 'text',
        value: 'abc',
        conditions: [CommandCondition(field: '开关', value: 'true')],
      ),
    ];
    expect(commandValuesForCopy(fields, {'开关': 'false', '文本': 'abc'}), {'开关': 'false'});
    expect(commandValuesForCopy(fields, {'开关': 'true', '文本': 'abc'}), {'开关': 'true', '文本': 'abc'});
  });

  test('resolveCommandValues fills remembered values and falls back to defaults for new fields', () {
    final fields = [
      CommandField(name: '数量', kind: 'number', value: '1'),
      CommandField(name: '物品', kind: 'text', value: 'apple'),
    ];
    expect(resolveCommandValues(fields, {'数量': '16', '旧字段': 'zz'}), {'数量': '16', '物品': 'apple'});
    expect(resolveCommandValues(fields, null), {'数量': '1', '物品': 'apple'});
    expect(parseStoredValues(jsonEncode({'数量': '8', '坏': 3})), {'数量': '8'});
    expect(parseStoredValues('not json'), isEmpty);
  });

  test('EffItem parses efficiency snapshot and validates editable entry forms', () {
    final snapshot = {
      'efficiency': {
        'items': [
          {
            'id': 'a',
            'name': '课程表',
            'category': 'web',
            'target': 'https://example.com',
            'useCount': 3,
          },
          {
            'id': 'b',
            'name': '填充',
            'category': 'mc-command',
            'target': r'fill ~1 ~2 ~3 ~4 ~5 ~6 $(方块)',
            'fields': [
              {'name': '方块', 'kind': 'list', 'value': 'stone', 'options': ['stone // 石头', 'dirt']},
            ],
          },
          {'id': '', 'name': 'drop', 'category': 'file', 'target': 'x'},
        ],
      },
    };
    final items = EffItem.listFromSnapshot(snapshot);
    expect(items.map((e) => e.id), ['a', 'b']);
    expect(items.first.isPhoneEditable, isTrue);
    expect(items.first.isWeb, isTrue);
    expect(items.last.isCommand, isTrue);
    expect(items.last.fields.single.options.length, 2);
    expect(splitCommandOption('stone // 石头').note, '石头');

    expect(validateEffEntryForm(name: '文档', category: 'file', target: r'D:\a.docx', note: ''), isNull);
    expect(validateEffEntryForm(name: '', category: 'file', target: 'x', note: ''), isNotNull);
    expect(validateEffEntryForm(name: 'a', category: 'web', target: 'example.com', note: ''), contains('http'));
    expect(validateEffEntryForm(name: 'a', category: 'web', target: 'ftp://example.com', note: ''), contains('http'));
    expect(validateEffEntryForm(name: 'a', category: 'folder', target: '   ', note: ''), isNotNull);
    expect(validateEffEntryForm(name: 'a', category: 'file', target: 'x', note: 'n' * 201), contains('200'));
    expect(validateEffEntryForm(name: 'a', category: 'launch', target: 'x', note: ''), isNotNull);
    expect(
      buildEffEntryInput(name: ' 课程表 ', category: 'web', target: ' https://example.com ', note: '  '),
      {'name': '课程表', 'category': 'web', 'target': 'https://example.com'},
    );
  });
}