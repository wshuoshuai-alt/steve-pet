import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { applyDoubaoMonitorSignal, IDLE_DOUBAO_MONITOR_STATE } from '../../src/main/doubao-monitor';
import { noticeFromSignal, parseNotices } from '../../src/main/notices';
import { parseSignal, SignalWatcher, signalDir, type SignalPayload } from '../../src/main/signals';

test('doubao monitor state machine tracks title, progress, terminal and failed states', () => {
  const base = new Date('2026-12-23T12:00:00.000Z');
  let state = { ...IDLE_DOUBAO_MONITOR_STATE };
  state = applyDoubaoMonitorSignal(state, { kind: 'progress', title: '整理周报', text: '正在收集数据', percent: 40 }, base);
  assert.deepEqual(state, {
    status: 'working',
    taskTitle: '整理周报',
    detail: '正在收集数据',
    percent: 40,
    updatedAt: base.toISOString(),
  });
  // 后续信号不带标题/百分比时沿用标题，并清掉旧的百分比（除非新信号自带）。
  state = applyDoubaoMonitorSignal(state, { kind: 'wait-reply', text: '需要确认是否继续' }, new Date('2026-12-23T12:01:00.000Z'));
  assert.deepEqual(state, {
    status: 'waiting-reply',
    taskTitle: '整理周报',
    detail: '需要确认是否继续',
    updatedAt: '2026-12-23T12:01:00.000Z',
  });
  state = applyDoubaoMonitorSignal(state, { kind: 'need-auth', text: '请求访问文件夹' }, new Date('2026-12-23T12:02:00.000Z'));
  assert.equal(state.status, 'need-auth');
  assert.equal(state.taskTitle, '整理周报');
  state = applyDoubaoMonitorSignal(state, { kind: 'progress', title: '整理月报', text: '继续处理' }, new Date('2026-12-23T12:03:00.000Z'));
  assert.equal(state.taskTitle, '整理月报');
  state = applyDoubaoMonitorSignal(state, { kind: 'task-done', text: '已生成文档', percent: 70 }, new Date('2026-12-23T12:04:00.000Z'));
  assert.equal(state.status, 'done');
  assert.equal(state.percent, 100);
  assert.equal(state.detail, '已生成文档');
  state = applyDoubaoMonitorSignal(state, { kind: 'task-failed', text: '接口超时' }, new Date('2026-12-23T12:05:00.000Z'));
  assert.equal(state.status, 'failed');
  assert.equal(state.taskTitle, '整理月报');
  assert.equal(state.detail, '接口超时');
});

test('signal parsing accepts task-failed and title, rejects unknown/oversized', () => {
  assert.deepEqual(parseSignal({ kind: 'task-failed', text: ' 失败原因 ', title: ' 一条任务 ', percent: 180 }), {
    kind: 'task-failed',
    text: '失败原因',
    title: '一条任务',
    percent: 100,
  });
  assert.equal(parseSignal({ kind: 'unknown' }), undefined);
  assert.equal(parseSignal({ kind: 'progress', title: 'x'.repeat(100), text: 'y'.repeat(200) })?.title?.length, 40);
  assert.equal(parseSignal({ kind: 'progress', title: 'x'.repeat(100), text: 'y'.repeat(200) })?.text?.length, 80);
  assert.equal(parseSignal(null), undefined);
});

test('noticeFromSignal keeps task title and failed kind across persistence', () => {
  const notice = noticeFromSignal({ kind: 'task-failed', text: '网络断开', title: '抓取网页', percent: 60 });
  assert.equal(notice.kind, 'task-failed');
  assert.equal(notice.taskTitle, '抓取网页');
  assert.equal(notice.percent, 60);
  assert.deepEqual(parseNotices(JSON.parse(JSON.stringify([notice]))), [notice]);
  assert.equal(parseNotices(JSON.parse(JSON.stringify([{ ...notice, id: 'blank-title', taskTitle: '   ' }])))[0]!.taskTitle, undefined);
  assert.deepEqual(parseNotices(JSON.parse(JSON.stringify([{ ...notice, id: 'bad-time', createdAt: 'not-a-date' }]))), []);
  assert.deepEqual(parseNotices(JSON.parse(JSON.stringify([{ id: 'bad', kind: 'unknown-kind', text: 'ok', createdAt: notice.createdAt }]))), []);
});

test('pet-signal CLI writes a valid signal file and rejects unknown kinds', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'desktop-pet-cli-'));
  const cli = path.resolve('tools/pet-signal.mjs');
  const ok = spawnSync(process.execPath, [cli, 'start', '--title', ' 写周报 ', '--text', ' 正在整理 ', '--percent', '42', '--dir', dir], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  const files = (await readdir(dir)).filter((name) => name.endsWith('.json'));
  assert.equal(files.length, 1);
  const payload = JSON.parse(await readFile(path.join(dir, files[0]!), 'utf8'));
  assert.equal(payload.kind, 'progress');
  assert.equal(payload.title, '写周报');
  assert.equal(payload.text, '正在整理');
  assert.equal(payload.percent, 42);
  assert.equal(typeof payload.sentAt, 'string');

  const bad = spawnSync(process.execPath, [cli, 'bogus', '--dir', dir], { encoding: 'utf8' });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /未知信号类型/);
  assert.equal((await readdir(dir)).filter((name) => name.endsWith('.json')).length, 1);
});

test('signal watcher picks up JSON signals and removes consumed files', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'desktop-pet-signals-'));
  const received: SignalPayload[] = [];
  const watcher = new SignalWatcher(dir, (signal) => received.push(signal), 20);
  await watcher.start();
  try {
    await writeFile(path.join(dir, '01.json'), JSON.stringify({ kind: 'wait-reply', title: '写周报', text: '请确认' }), 'utf8');
    await writeFile(path.join(dir, '02.json'), '{not json', 'utf8');
    const deadline = Date.now() + 2000;
    while (received.length === 0 && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(received.length, 1);
    assert.equal(received[0]!.kind, 'wait-reply');
    assert.equal(received[0]!.title, '写周报');
    await assert.rejects(readFile(path.join(dir, '01.json'), 'utf8'));
    await assert.rejects(readFile(path.join(dir, '02.json'), 'utf8'));
    assert.equal(signalDir('C:\\data').endsWith(path.join('data', 'signals')), true);
  } finally {
    watcher.stop();
  }
});