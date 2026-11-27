import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { JsonLogger } from '../../src/main/logger';

test('日志超过上限后滚动为 .1/.2，且新日志仍可写', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'stevepet-log-'));
  const file = path.join(dir, 'app.log');
  const logger = new JsonLogger(file, 400, 2);

  await logger.write('info', 'first', { value: 'x'.repeat(80) });
  await logger.write('info', 'second', { value: 'y'.repeat(80) });
  await logger.write('info', 'third', { value: 'z'.repeat(80) });
  await logger.write('info', 'fourth', {});

  const files = (await readdir(dir)).sort();
  assert.deepEqual(files, ['app.log', 'app.log.1']);
  const current = await readFile(file, 'utf8');
  assert.match(current, /fourth/);
  const rotated = await readFile(`${file}.1`, 'utf8');
  assert.match(rotated, /third/);
});

test('clear 清掉当前日志与滚动副本', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'stevepet-log-'));
  const file = path.join(dir, 'app.log');
  const logger = new JsonLogger(file, 40, 2);
  await logger.write('info', 'a', { value: 'x'.repeat(60) });
  await logger.write('info', 'b', { value: 'y'.repeat(60) });
  await logger.clear();
  const files = await readdir(dir);
  assert.deepEqual(files, []);
});
