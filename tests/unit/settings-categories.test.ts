import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COLLAPSIBLE_SETTINGS_GROUPS,
  DEFAULT_SETTINGS_CATEGORY,
  SETTINGS_CATEGORIES,
  orderedSettingGroupIds,
  settingsCategoryOfGroup,
} from '../../src/shared/settings-categories';
import { SETTINGS_SEARCH_GROUPS, searchSettingsGroups } from '../../src/shared/settings-search';

const EXPECTED_GROUPS = [
  'search', 'window', 'audio', 'office', 'game', 'doubao', 'sync',
  'monitor', 'extension', 'pet', 'skin', 'behavior', 'efficiency', 'hotkeys', 'about',
];

test('设置页 6 大类覆盖全部分组且不重复', () => {
  assert.equal(SETTINGS_CATEGORIES.length, 6);
  const ids = SETTINGS_CATEGORIES.map((category) => category.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes(DEFAULT_SETTINGS_CATEGORY));

  const ordered = orderedSettingGroupIds();
  assert.equal(ordered.length, EXPECTED_GROUPS.length);
  assert.equal(new Set(ordered).size, ordered.length);
  for (const groupId of EXPECTED_GROUPS) {
    assert.ok(ordered.includes(groupId), `缺少分组 ${groupId}`);
    assert.ok(settingsCategoryOfGroup(groupId), `分组 ${groupId} 没有分类`);
  }
  assert.equal(settingsCategoryOfGroup('pet')?.id, 'appearance');
  assert.equal(settingsCategoryOfGroup('audio')?.id, 'system');
  assert.equal(settingsCategoryOfGroup('office')?.id, 'modes');
  assert.equal(settingsCategoryOfGroup('hotkeys')?.id, 'efficiency');
  assert.equal(settingsCategoryOfGroup('sync')?.id, 'extensions');
  assert.equal(settingsCategoryOfGroup('extension')?.id, 'extensions');
  assert.equal(settingsCategoryOfGroup('about')?.id, 'advanced');
  assert.equal(settingsCategoryOfGroup('not-a-group'), null);
});

test('折叠模块都属于对应分类', () => {
  for (const groupId of COLLAPSIBLE_SETTINGS_GROUPS) {
    assert.ok(settingsCategoryOfGroup(groupId), `折叠模块 ${groupId} 没有分类`);
  }
});

test('全局搜索索引与设置页分组一致，并保留常用旧关键词', () => {
  const indexIds = SETTINGS_SEARCH_GROUPS.map((group) => group.id).sort();
  assert.deepEqual(indexIds, [...EXPECTED_GROUPS].sort());
  assert.equal(searchSettingsGroups('桌宠外观')[0]?.id, 'pet');
  assert.equal(searchSettingsGroups('桌宠大小')[0]?.id, 'pet');
  assert.equal(searchSettingsGroups('搜索与拼音')[0]?.id, 'search');
  assert.equal(searchSettingsGroups('悬浮球与功能球')[0]?.id, 'efficiency');
  assert.equal(searchSettingsGroups('效率与悬浮球')[0]?.id, 'efficiency');
});