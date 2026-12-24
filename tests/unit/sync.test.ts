import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SyncPairingStore } from '../../src/main/sync/pairing';
import { SyncHub } from '../../src/main/sync/hub';
import { lanHosts } from '../../src/main/sync/net';
import { renderQrDataUrl, renderQrSvg } from '../../src/main/sync/qr';
import {
  SYNC_MIRRORED_PET_STATES,
  SYNC_PET_ACTION_IDS,
  isMirroredPetState,
  parseSyncCommand,
  type SyncCommand,
  type SyncMirroredPetState,
  type SyncServerMessage,
  type SyncSnapshotData,
} from '../../src/shared/sync-protocol';

function emptySnapshotData(): SyncSnapshotData {
  return {
    serverName: 'test-pc',
    serverVersion: '2.0.0',
    profile: { displayName: '史蒂夫', title: '方块世界居民', personality: [] },
    stats: {
      affection: 10, mood: 80, todayInteractions: 0, companionMinutes: 0,
      totalCompanionMs: 0, totalInteractions: 0, daysTogether: 1, lastInteractionDate: '',
      level: 1, experience: 0,
    } as unknown as SyncSnapshotData['stats'],
    pet: { stateId: 'idle', updatedAt: 0 },
    survival: null,
    inventory: null,
    equipment: null,
    pets: [],
    companion: null,
    alarms: null,
    anniversaries: [],
    reminders: [],
    cards: [],
    notices: [],
    clipboard: [],
    interactions: [],
    actions: [],
    office: { mode: 'default', active: false },
  };
}

function openClient(url: string): Promise<{ socket: WebSocket; messages: SyncServerMessage[]; waitFor: (predicate: (msg: SyncServerMessage) => boolean, timeoutMs?: number) => Promise<SyncServerMessage> }> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const messages: SyncServerMessage[] = [];
    const waiters: Array<{ predicate: (msg: SyncServerMessage) => boolean; resolve: (msg: SyncServerMessage) => void }> = [];
    socket.addEventListener('message', (event) => {
      const parsed = JSON.parse(String(event.data)) as SyncServerMessage;
      messages.push(parsed);
      for (const waiter of [...waiters]) {
        if (waiter.predicate(parsed)) {
          waiters.splice(waiters.indexOf(waiter), 1);
          waiter.resolve(parsed);
        }
      }
    });
    socket.addEventListener('open', () => {
      resolve({
        socket,
        messages,
        waitFor: (predicate, timeoutMs = 3000) => {
          const existing = messages.find(predicate);
          if (existing) return Promise.resolve(existing);
          return new Promise<SyncServerMessage>((innerResolve, innerReject) => {
            const timer = setTimeout(() => innerReject(new Error('Timed out waiting for message')), timeoutMs);
            waiters.push({
              predicate,
              resolve: (msg) => { clearTimeout(timer); innerResolve(msg); },
            });
          });
        },
      });
    });
    socket.addEventListener('error', () => reject(new Error('WebSocket connection failed')));
  });
}

test('SYNC_MIRRORED_PET_STATES covers base states, drink and all 19 pet actions', () => {
  for (const base of ['idle', 'eat', 'happy', 'mine', 'notify', 'peek', 'place', 'drink']) {
    assert.ok(isMirroredPetState(base), base);
  }
  assert.equal(SYNC_PET_ACTION_IDS.length, 19);
  for (const action of SYNC_PET_ACTION_IDS) {
    assert.ok((SYNC_MIRRORED_PET_STATES as readonly string[]).includes(action), action);
    assert.ok(isMirroredPetState(action), action);
  }
  assert.equal(isMirroredPetState('walk'), false);
  assert.equal(isMirroredPetState('blink'), false);
  assert.equal(isMirroredPetState(''), false);
});

test('parseSyncCommand accepts valid commands and rejects malformed ones', () => {
  assert.deepEqual(parseSyncCommand({ op: 'feed', itemId: 'apple' }), { op: 'feed', itemId: 'apple' });
  assert.deepEqual(parseSyncCommand({ op: 'inv-select', index: 3 }), { op: 'inv-select', index: 3 });
  assert.deepEqual(parseSyncCommand({ op: 'clip-clear' }), { op: 'clip-clear' });
  assert.throws(() => parseSyncCommand({ op: 'nope' }));
  assert.throws(() => parseSyncCommand({ op: 'inv-select', index: 9 }));
  assert.throws(() => parseSyncCommand({ op: 'inv-move', from: { area: 'main', index: 0 }, to: { area: 'offhand', index: 1 } }));
  assert.throws(() => parseSyncCommand({ op: 'card-action', id: 'c1', action: 'snooze' }));
  assert.throws(() => parseSyncCommand({ op: 'feed', itemId: '' }));
  // v2.1.14：手机端动作搬运 + 默认/办公模式切换命令。
  assert.deepEqual(parseSyncCommand({ op: 'pet-action', id: 'clap' }), { op: 'pet-action', id: 'clap' });
  assert.throws(() => parseSyncCommand({ op: 'pet-action', id: 'not-a-real-action' }));
  assert.throws(() => parseSyncCommand({ op: 'pet-action' }));
  assert.deepEqual(parseSyncCommand({ op: 'office-mode', active: true }), { op: 'office-mode', active: true });
  assert.deepEqual(parseSyncCommand({ op: 'office-mode', active: false }), { op: 'office-mode', active: false });
  assert.throws(() => parseSyncCommand({ op: 'office-mode', active: 'yes' }));
  assert.throws(() => parseSyncCommand({ op: 'office-mode' }));
});

test('SyncPairingStore persists token, devices and rotation', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'steve-sync-pair-'));
  try {
    const file = path.join(dir, 'sync.json');
    const store = new SyncPairingStore(file);
    await store.load();
    assert.match(store.token, /^[a-f0-9]{32}$/);
    assert.equal(store.enabled, true);

    const touched = await store.touchDevice(undefined, ' 我的手机 ');
    assert.equal(touched.name, '我的手机');
    assert.equal(store.listDevices().length, 1);
    await store.setEnabled(false);

    const reloaded = new SyncPairingStore(file);
    await reloaded.load();
    assert.equal(reloaded.token, store.token);
    assert.equal(reloaded.enabled, false);
    assert.equal(reloaded.listDevices()[0]?.name, '我的手机');

    const nextToken = await reloaded.regenerateToken();
    assert.notEqual(nextToken, store.token);
    assert.equal(reloaded.listDevices().length, 0);

    await reloaded.touchDevice('dev-a', '手机A');
    await reloaded.removeDevice('dev-a');
    assert.equal(reloaded.listDevices().length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('qr renderer outputs svg data url and lanHosts returns strings', () => {
  const svg = renderQrSvg('{"v":1}');
  assert.match(svg, /<svg/);
  const url = renderQrDataUrl('{"v":1}');
  assert.ok(url.startsWith('data:image/svg+xml;base64,'));
  const hosts = lanHosts();
  assert.ok(Array.isArray(hosts));
  assert.ok(hosts.every((item) => typeof item === 'string'));
});

test('SyncHub: auth, welcome, idempotent commands, broadcast and token rotation', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'steve-sync-hub-'));
  const pairing = new SyncPairingStore(path.join(dir, 'sync.json'));
  await pairing.load();
  const executed: SyncCommand[] = [];
  let affection = 10;
  let petState: SyncMirroredPetState = 'idle';
  const hub = new SyncHub({
    serverName: 'test-pc',
    serverVersion: '2.0.0',
    pairing,
    preferredPort: 39680,
    getSnapshot: () => ({
      ...emptySnapshotData(),
      stats: { ...emptySnapshotData().stats, affection },
      pet: { stateId: petState, updatedAt: Date.now() },
      notices: [{ id: 'notice-1', kind: 'mc-monitor', text: '骨头 64 个', createdAt: new Date().toISOString() }],
    }),
    execute: async (cmd) => {
      executed.push(cmd);
      if (cmd.op === 'interact') {
        affection += 5;
        return { ok: true, message: '摸头成功' };
      }
      return { ok: true, message: 'ok' };
    },
  });
  try {
    await hub.start();
    assert.equal(hub.running, true);
    const port = hub.port;
    assert.ok(typeof port === 'number');
    const base = `ws://127.0.0.1:${port}/ws`;

    // 错误 token：被关闭（4001）且不发 welcome。
    const bad = await openClient(`${base}?token=wrong&device=bad&name=坏手机`);
    const badClose = await new Promise<number>((resolve) => bad.socket.addEventListener('close', (event) => resolve(event.code)));
    assert.equal(badClose, 4001);

    // 正确 token：welcome 带快照。
    const phone = await openClient(`${base}?token=${pairing.token}&device=phone-a&name=手机A`);
    const welcome = await phone.waitFor((msg) => msg.type === 'welcome');
    assert.equal(welcome.type, 'welcome');
    if (welcome.type === 'welcome') {
      assert.equal(welcome.snapshot.protocol, 1);
      assert.equal(welcome.snapshot.stats.affection, 10);
      assert.equal(welcome.snapshot.notices.length, 1);
      assert.equal(welcome.snapshot.notices[0]?.text, '骨头 64 个');
    }
    assert.equal(hub.connectedCount, 1);
    assert.equal(pairing.listDevices()[0]?.name, '手机A');

    // 第二台手机：接收广播。
    const tablet = await openClient(`${base}?token=${pairing.token}&device=tablet-b&name=平板`);
    await tablet.waitFor((msg) => msg.type === 'welcome');

    phone.socket.send(JSON.stringify({ type: 'cmd', id: 'cmd-1', cmd: { op: 'interact', id: 'headpat' } }));
    const result = await phone.waitFor((msg) => msg.type === 'cmdResult' && msg.id === 'cmd-1');
    assert.equal(result.type, 'cmdResult');
    if (result.type === 'cmdResult') {
      assert.equal(result.ok, true);
      assert.equal(result.message, '摸头成功');
      assert.equal(result.snapshot?.stats.affection, 15);
    }
    assert.equal(executed.length, 1);

    // 幂等重放：同一 id 不重复执行，直接回上次结果 + 当前快照（rev 不递增）。
    const firstRev = result.type === 'cmdResult' ? result.rev : undefined;
    phone.socket.send(JSON.stringify({ type: 'cmd', id: 'cmd-1', cmd: { op: 'interact', id: 'headpat' } }));
    const deadline = Date.now() + 3000;
    while (phone.messages.filter((msg) => msg.type === 'cmdResult' && msg.id === 'cmd-1').length < 2) {
      if (Date.now() > deadline) throw new Error('Timed out waiting for replayed cmdResult');
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const replays = phone.messages.filter((msg) => msg.type === 'cmdResult' && msg.id === 'cmd-1');
    const replay = replays[1];
    assert.equal(replay?.type === 'cmdResult' ? replay.ok : undefined, true);
    assert.equal(replay?.type === 'cmdResult' ? replay.rev : undefined, firstRev);
    assert.equal(executed.filter((cmd) => cmd.op === 'interact').length, 1);

    // 另一台设备收到广播的最新快照。
    const pushed = await tablet.waitFor((msg) => msg.type === 'snapshot' && msg.snapshot.stats.affection === 15);
    assert.equal(pushed.type, 'snapshot');

    // 史蒂夫动作变化（渲染层上报 → 主进程写 petLiveState → scheduleBroadcast）也会推给手机。
    assert.equal(pushed.type === 'snapshot' ? pushed.snapshot.pet.stateId : undefined, 'idle');
    petState = 'eat';
    hub.scheduleBroadcast(0);
    const petPushed = await tablet.waitFor((msg) => msg.type === 'snapshot' && msg.snapshot.pet.stateId === 'eat');
    assert.equal(petPushed.type === 'snapshot' ? petPushed.snapshot.pet.stateId : undefined, 'eat');

    // Ping → Pong。
    phone.socket.send(JSON.stringify({ type: 'ping', t: 123 }));
    const pong = await phone.waitFor((msg) => msg.type === 'pong');
    assert.equal(pong.type === 'pong' ? pong.t : undefined, 123);

    // 重置配对码：已连设备被踢下线，旧 token 失效。
    const oldToken = pairing.token;
    const closed = new Promise<number>((resolve) => phone.socket.addEventListener('close', (event) => resolve(event.code)));
    await hub.regenerateToken();
    assert.equal(await closed, 4001);
    assert.equal(pairing.listDevices().length, 0);

    const stale = await openClient(`${base}?token=${oldToken}&device=stale&name=旧手机`);
    const staleClose = await new Promise<number>((resolve) => stale.socket.addEventListener('close', (event) => resolve(event.code)));
    assert.equal(staleClose, 4001);
  } finally {
    hub.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

test('SyncHub: falls back to next port when preferred port is occupied', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'steve-sync-port-'));
  const pairing = new SyncPairingStore(path.join(dir, 'sync.json'));
  await pairing.load();
  const blocker = createServer();
  await new Promise<void>((resolve) => blocker.listen(0, '0.0.0.0', resolve));
  const occupied = (blocker.address() as AddressInfo).port;
  const hub = new SyncHub({
    serverName: 'test-pc',
    serverVersion: '2.0.0',
    pairing,
    preferredPort: occupied,
    getSnapshot: emptySnapshotData,
    execute: async () => ({ ok: true, message: 'ok' }),
  });
  try {
    await hub.start();
    assert.equal(hub.running, true);
    assert.equal(hub.port, occupied + 1);
  } finally {
    hub.stop();
    await new Promise<void>((resolve) => blocker.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  }
});

test('SyncHub: serializes commands per connection and dedupes in-flight resends', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'steve-sync-order-'));
  const pairing = new SyncPairingStore(path.join(dir, 'sync.json'));
  await pairing.load();
  const timeline: string[] = [];
  const hub = new SyncHub({
    serverName: 'test-pc',
    serverVersion: '2.0.0',
    pairing,
    preferredPort: 39700,
    getSnapshot: emptySnapshotData,
    execute: async (cmd) => {
      const label = cmd.op === 'interact' ? `interact:${cmd.id}` : cmd.op;
      timeline.push(`start:${label}`);
      await new Promise((resolve) => setTimeout(resolve, 80));
      timeline.push(`end:${label}`);
      return { ok: true, message: 'ok' };
    },
  });
  try {
    await hub.start();
    const port = hub.port;
    assert.ok(typeof port === 'number');
    const base = `ws://127.0.0.1:${port}/ws`;

    // 同一连接连续发两条：必须按到达顺序串行执行，不能并发。
    const phone = await openClient(`${base}?token=${pairing.token}&device=phone-seq&name=手机`);
    await phone.waitFor((msg) => msg.type === 'welcome');
    phone.socket.send(JSON.stringify({ type: 'cmd', id: 'seq-1', cmd: { op: 'interact', id: 'headpat' } }));
    phone.socket.send(JSON.stringify({ type: 'cmd', id: 'seq-2', cmd: { op: 'interact', id: 'feed-apple' } }));
    await phone.waitFor((msg) => msg.type === 'cmdResult' && msg.id === 'seq-2');
    assert.deepEqual(timeline, [
      'start:interact:headpat', 'end:interact:headpat',
      'start:interact:feed-apple', 'end:interact:feed-apple',
    ]);

    // 同一条命令在执行期间从另一条连接重发：等待同一份结果，不重复执行。
    timeline.length = 0;
    const first = await openClient(`${base}?token=${pairing.token}&device=phone-d1&name=手机1`);
    const second = await openClient(`${base}?token=${pairing.token}&device=phone-d2&name=手机2`);
    await first.waitFor((msg) => msg.type === 'welcome');
    await second.waitFor((msg) => msg.type === 'welcome');
    first.socket.send(JSON.stringify({ type: 'cmd', id: 'dup-1', cmd: { op: 'interact', id: 'place-block' } }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    second.socket.send(JSON.stringify({ type: 'cmd', id: 'dup-1', cmd: { op: 'interact', id: 'place-block' } }));
    const [r1, r2] = await Promise.all([
      first.waitFor((msg) => msg.type === 'cmdResult' && msg.id === 'dup-1'),
      second.waitFor((msg) => msg.type === 'cmdResult' && msg.id === 'dup-1'),
    ]);
    assert.equal(r1.type === 'cmdResult' ? r1.ok : undefined, true);
    assert.equal(r2.type === 'cmdResult' ? r2.ok : undefined, true);
    assert.deepEqual(timeline, ['start:interact:place-block', 'end:interact:place-block']);
    first.socket.close();
    second.socket.close();
    phone.socket.close();
  } finally {
    hub.stop();
    await rm(dir, { recursive: true, force: true });
  }
});