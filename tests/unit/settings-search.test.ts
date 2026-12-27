import test from 'node:test';
import assert from 'node:assert/strict';
import { searchSettingsGroups, settingsTextMatches } from '../../src/shared/settings-search';

test('全局搜索能按名称找到手机同步和存档监控设置分组', () => {
  const sync = searchSettingsGroups('手机同步');
  assert.equal(sync[0]?.id, 'sync');
  const monitor = searchSettingsGroups('存档监控');
  assert.equal(monitor[0]?.id, 'monitor');
  assert.equal(searchSettingsGroups('史蒂夫桌宠监控')[0]?.id, 'doubao');
  assert.equal(searchSettingsGroups('插件')[0]?.id, 'doubao');
  assert.equal(searchSettingsGroups('扩展与工具')[0]?.id, 'extension');
});

test('手机同步和存档监控分组支持关键词与全拼检索', () => {
  assert.equal(searchSettingsGroups('二维码')[0]?.id, 'sync');
  assert.equal(searchSettingsGroups('精妙背包')[0]?.id, 'monitor');
  assert.equal(searchSettingsGroups('shoujitongbu')[0]?.id, 'sync');
  assert.equal(searchSettingsGroups('cundangjiankong')[0]?.id, 'monitor');
  assert.equal(searchSettingsGroups('kuozhanyugongju')[0]?.id, 'extension');
});

test('设置页内搜索关键词可命中手机同步和存档监控', () => {
  const syncWords = '手机同步 手机 同步 二维码 扫码 配对 局域网 Wi-Fi 端口 设备 解绑 连接 远程';
  const monitorWords = '存档监控 存档 监控 我的世界 minecraft 模组 容器 箱子 背包 精妙背包 精致存储 机械动力 储罐 流体 能量 提醒 阈值';
  assert.equal(settingsTextMatches(syncWords, '手机同步'), true);
  assert.equal(settingsTextMatches(syncWords, '二维码'), true);
  assert.equal(settingsTextMatches(monitorWords, '存档监控'), true);
  assert.equal(settingsTextMatches(monitorWords, '精妙背包'), true);
  assert.equal(settingsTextMatches(monitorWords, '精妙背包', { pinyinFull: false, pinyinInitials: true }), true);
});