import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import {
  MC_MONITOR_TEXT_LIMIT, MC_MONITOR_TITLE_LIMIT, buildMonitorAlert, parseMcMonitorRuleInput, parseMcMonitorRuleInputs,
  parseMcSnapshotPayload, ruleTriggered,
  type McMonitorRuleSnapshot, type McSnapshotPayload,
} from '../../src/shared/mc-monitor';
import { McMonitorEvaluator, McMonitorService, type McMonitorAlert } from '../../src/main/mc-monitor';

function baselineSnapshot(overrides: Partial<McSnapshotPayload> = {}): McSnapshotPayload {
  return {
    type: 'snapshot',
    version: 1,
    ts: 1000,
    world: '1111111',
    player: 'Steve',
    monitors: [
      {
        id: 'm1',
        mode: 'container',
        source: 'block',
        containerType: 'block',
        label: '刷怪塔箱子',
        dimension: 'minecraft:overworld',
        x: 10,
        y: 64,
        z: -3,
        available: true,
        conflict: false,
        candidates: [],
        rules: [
          { type: 'item', id: 'minecraft:bone', label: '骨头', op: 'above', threshold: 64, unit: '', value: 10, applicable: true, triggered: false },
          { type: 'fluid', id: 'minecraft:lava', label: '熔岩', op: 'below', threshold: 1, unit: 'bucket', value: 2, applicable: true, triggered: false },
        ],
      },
    ],
    ...overrides,
  };
}

function setRule(snapshot: McSnapshotPayload, index: number, value: number): void {
  const rule = snapshot.monitors[0]!.rules[index]!;
  snapshot.monitors[0]!.rules[index] = { ...rule, value, triggered: ruleTriggered({ ...rule, value }) };
}

test('parseMcSnapshotPayload sanitizes payload and rejects invalid lines', () => {
  assert.equal(parseMcSnapshotPayload('not json'), null);
  assert.equal(parseMcSnapshotPayload('{"type":"other"}'), null);
  const payload = parseMcSnapshotPayload(JSON.stringify({
    type: 'snapshot',
    version: 1,
    ts: 123,
    world: ' 世界\u0000 ',
    player: 'Steve',
    monitors: [
      { id: 'm1', label: '箱子', available: true, conflict: false, rules: [{ type: 'item', id: 'minecraft:bone', label: '骨头', op: 'above', threshold: 64, unit: '', value: 65, applicable: true, triggered: true }] },
      { id: '', label: '无 id 应丢弃', rules: [] },
      'bad',
    ],
  }));
  assert.ok(payload);
  assert.equal(payload.world, '世界');
  assert.equal(payload.monitors.length, 1);
  assert.equal(payload.monitors[0]!.label, '箱子');
  assert.equal(payload.monitors[0]!.rules[0]!.triggered, true);
  assert.equal(payload.monitors[0]!.rules[0]!.op, 'above');
});

test('ruleTriggered uses strict comparison and respects applicable', () => {
  assert.equal(ruleTriggered({ op: 'above', threshold: 64, value: 64, applicable: true }), false);
  assert.equal(ruleTriggered({ op: 'above', threshold: 64, value: 65, applicable: true }), true);
  assert.equal(ruleTriggered({ op: 'below', threshold: 10, value: 9, applicable: true }), true);
  assert.equal(ruleTriggered({ op: 'below', threshold: 10, value: 10, applicable: true }), false);
  assert.equal(ruleTriggered({ op: 'above', threshold: 1, value: 99, applicable: false }), false);
});

test('evaluator merges simultaneous triggered rules, repeats while unresolved, resets on recovery', () => {
  const evaluator = new McMonitorEvaluator();
  const snapshot = baselineSnapshot();
  // 两条规则同时超过阈值 → 合并成一条提醒。
  setRule(snapshot, 0, 70);
  setRule(snapshot, 1, 0);
  let alerts = evaluator.ingest(snapshot, 1_000_000, 5);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0]!.kind, 'new');
  assert.equal(alerts[0]!.title, '刷怪塔箱子');
  assert.equal(alerts[0]!.activeRules.length, 2);
  assert.match(alerts[0]!.text, /骨头 70/);
  assert.match(alerts[0]!.text, /熔岩 0 桶/);
  assert.ok(alerts[0]!.text.length <= MC_MONITOR_TEXT_LIMIT);

  // 30 秒后仍未到 5 分钟重复间隔 → 不重复提醒。
  alerts = evaluator.ingest(snapshot, 1_030_000, 5);
  assert.equal(alerts.length, 0);
  // 5 分钟后仍未恢复 → 重复提醒。
  alerts = evaluator.ingest(snapshot, 1_300_000, 5);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0]!.kind, 'repeat');
  // 重复间隔为 0 时不再重复。
  alerts = evaluator.ingest(snapshot, 2_000_000, 0);
  assert.equal(alerts.length, 0);

  // 全部恢复 → 重置；再次触发算新提醒。
  const recovered = baselineSnapshot();
  setRule(recovered, 0, 10);
  setRule(recovered, 1, 2);
  assert.equal(evaluator.ingest(recovered, 2_001_000, 5).length, 0);
  const retriggered = baselineSnapshot();
  setRule(retriggered, 0, 80);
  setRule(retriggered, 1, 2);
  alerts = evaluator.ingest(retriggered, 2_002_000, 5);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0]!.kind, 'new');
  assert.match(alerts[0]!.text, /骨头 80/);
  assert.doesNotMatch(alerts[0]!.text, /熔岩/);

  // 后加入的新规则触发时，会与仍处于触发中的旧规则合并提醒。
  setRule(retriggered, 1, 0);
  alerts = evaluator.ingest(retriggered, 2_003_000, 5);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0]!.kind, 'new');
  assert.equal(alerts[0]!.activeRules.length, 2);
});

test('evaluator skips unavailable/conflicting monitors without resetting active state', () => {
  const evaluator = new McMonitorEvaluator();
  const snapshot = baselineSnapshot();
  setRule(snapshot, 0, 70);
  assert.equal(evaluator.ingest(snapshot, 1000, 1).length, 1);
  const conflict = baselineSnapshot();
  setRule(conflict, 0, 70);
  conflict.monitors[0]!.conflict = true;
  conflict.monitors[0]!.conflictReason = '容器内存在两个监控器';
  assert.equal(evaluator.ingest(conflict, 2000, 1).length, 0);
  const unavailable = baselineSnapshot();
  setRule(unavailable, 0, 70);
  unavailable.monitors[0]!.available = false;
  assert.equal(evaluator.ingest(unavailable, 3000, 1).length, 0);
  // 冲突解除后同一触发仍在持续：之前已提醒过，不当作新触发。
  assert.equal(evaluator.ingest(snapshot, 4000, 1).length, 0);
  // 监控器从快照中消失后状态被清理，重新出现时按新触发处理。
  assert.equal(evaluator.ingest(baselineSnapshot({ monitors: [] }), 5000, 1).length, 0);
  assert.equal(evaluator.ingest(snapshot, 6000, 1).length, 1);
});

test('buildMonitorAlert keeps title <= 40 and text <= 80 with many long rules', () => {
  const rules: McMonitorRuleSnapshot[] = Array.from({ length: 8 }, (_, index) => ({
    type: 'item',
    id: `minecraft:item_${index}`,
    label: `非常非常长的物品名称第${index + 1}号`,
    op: 'above',
    threshold: 64,
    unit: '',
    value: 12345,
    applicable: true,
    triggered: true,
  }));
  const alert = buildMonitorAlert('一个名字也特别特别长的刷怪塔主箱子监控器', rules);
  assert.ok(alert.title.length <= MC_MONITOR_TITLE_LIMIT);
  assert.ok(alert.text.length <= MC_MONITOR_TEXT_LIMIT, `text length ${alert.text.length}: ${alert.text}`);
  assert.match(alert.text, /等\d+项/);
});

test('service receives NDJSON snapshots over TCP and emits merged alert', async () => {
  const probe = net.createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const address = probe.address();
  assert.ok(address && typeof address === 'object');
  const port = address.port;
  await new Promise<void>((resolve) => probe.close(() => resolve()));

  const alerts: McMonitorAlert[] = [];
  let lastState = '';
  const service = new McMonitorService({
    port,
    host: '127.0.0.1',
    getRepeatMinutes: () => 0,
    onAlert: (alert) => alerts.push(alert),
    onState: (state) => { lastState = state.connected ? 'connected' : 'idle'; },
  });
  service.setEnabled(true);
  await new Promise<void>((resolve, reject) => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (service.state().listening) { clearInterval(timer); resolve(); }
      else if (Date.now() - started > 3000) { clearInterval(timer); reject(new Error('service did not start listening')); }
    }, 20);
  });

  const snapshot = baselineSnapshot();
  setRule(snapshot, 0, 70);
  const socket = net.createConnection({ port, host: '127.0.0.1' });
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve());
    socket.once('error', reject);
  });
  socket.write(`${JSON.stringify(snapshot)}\n`);
  await new Promise<void>((resolve, reject) => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (alerts.length > 0) { clearInterval(timer); resolve(); }
      else if (Date.now() - started > 3000) { clearInterval(timer); reject(new Error('no alert emitted')); }
    }, 20);
  });
  assert.equal(lastState, 'connected');
  const state = service.state();
  assert.equal(state.connected, true);
  assert.equal(state.world, '1111111');
  assert.equal(state.monitors.length, 1);
  assert.equal(state.monitors[0]!.rules[0]!.value, 70);
  assert.equal(alerts[0]!.kind, 'new');
  assert.match(alerts[0]!.text, /骨头 70/);

  socket.end();
  await new Promise<void>((resolve) => setTimeout(resolve, 80));
  service.stop();
  assert.equal(service.state().listening, false);
  assert.equal(service.state().connected, false);
  assert.equal(service.state().monitors.length, 0);
});
test('parseMcSnapshotPayload keeps sanitized candidates and parseMcMonitorRuleInputs validates edits', () => {
  const payload = baselineSnapshot();
  (payload.monitors[0] as unknown as Record<string, unknown>).candidates = [
    { type: 'item', id: 'minecraft:apple', label: '苹果', value: 12, unit: '' },
    { type: 'fluid', id: 'minecraft:water', label: '', value: 3, unit: 'bucket' },
    { type: 'item', id: 'minecraft:apple', label: '重复', value: 12, unit: '' },
    { type: 'bad', id: 'x', value: 1 },
    { type: 'energy', id: 'fe', value: 'oops', unit: 'FE' },
  ];
  const parsed = parseMcSnapshotPayload(JSON.stringify(payload));
  assert.ok(parsed);
  assert.deepEqual(parsed!.monitors[0]!.candidates, [
    { type: 'item', id: 'minecraft:apple', label: '苹果', value: 12, unit: '' },
    { type: 'fluid', id: 'minecraft:water', label: 'minecraft:water', value: 3, unit: 'bucket' },
    { type: 'energy', id: 'fe', label: 'fe', value: 0, unit: 'FE' },
  ]);

  assert.deepEqual(parseMcMonitorRuleInput({ type: 'item', id: ' minecraft:bone ', op: 'below', threshold: 64, unit: 'ignored' }), {
    type: 'item', id: 'minecraft:bone', op: 'below', threshold: 64, unit: '',
  });
  assert.deepEqual(parseMcMonitorRuleInput({ type: 'fluid', id: 'minecraft:lava', op: 'above', threshold: 1, unit: 'bucket' }), {
    type: 'fluid', id: 'minecraft:lava', op: 'above', threshold: 1, unit: 'bucket',
  });
  assert.deepEqual(parseMcMonitorRuleInput({ type: 'fluid', id: 'minecraft:water', op: 'below', threshold: 500 }), {
    type: 'fluid', id: 'minecraft:water', op: 'below', threshold: 500, unit: 'mb',
  });
  assert.deepEqual(parseMcMonitorRuleInput({ type: 'energy', id: 'fe', op: 'below', threshold: -1 }), {
    type: 'energy', id: 'fe', op: 'below', threshold: -1, unit: '',
  });
  assert.throws(() => parseMcMonitorRuleInput({ type: 'item', id: 'x', op: 'below', threshold: 1.5 }));
  assert.throws(() => parseMcMonitorRuleInput({ type: 'item', id: 'x', op: 'below', threshold: 1e12 + 1 }));
  assert.throws(() => parseMcMonitorRuleInput({ type: 'item', id: 'x', op: 'below', threshold: Number.NaN }));
  // 物品/能量不接受自定义单位：传了也会被归一成空字符串。
  assert.deepEqual(parseMcMonitorRuleInput({ type: 'item', id: 'x', op: 'below', threshold: 1, unit: 'bucket' }), {
    type: 'item', id: 'x', op: 'below', threshold: 1, unit: '',
  });
  assert.throws(() => parseMcMonitorRuleInput({ type: 'fluid', id: 'x', op: 'below', threshold: 1, unit: 'FE' }));
  assert.throws(() => parseMcMonitorRuleInput({ type: 'bad', id: 'x', op: 'below', threshold: 1 }));
  assert.throws(() => parseMcMonitorRuleInput({ type: 'item', id: ' ', op: 'below', threshold: 1 }));
  assert.throws(() => parseMcMonitorRuleInput({ type: 'item', id: 'x', op: 'equal', threshold: 1 }));
  assert.deepEqual(parseMcMonitorRuleInputs([]), []);
  assert.throws(() => parseMcMonitorRuleInputs(new Array(65).fill({ type: 'item', id: 'x', op: 'above', threshold: 1 })));
});
