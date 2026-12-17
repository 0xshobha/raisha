import { test } from 'node:test';
import assert from 'node:assert/strict';
import { watchdog } from '../src/watchdog.ts';

function service() {
  return { NOTIFY_SOCKET: '/run/test', WATCHDOG_USEC: '90000000', WATCHDOG_PID: String(process.pid) };
}
test('a foreground process or inherited child cannot notify the parent watchdog', () => {
  assert.equal(watchdog({}), undefined);
  assert.equal(watchdog({ ...service(), WATCHDOG_USEC: '0' }), undefined);
  assert.equal(watchdog({ ...service(), WATCHDOG_PID: '0' }), undefined);
});
test('watchdog requires fresh progress and never overlaps notifications', async () => {
  const env = service();
  const sent: string[] = [];
  const pending = Promise.withResolvers<void>();
  const report = watchdog(env, async (socket) => {
    sent.push(socket);
    await pending.promise;
  })!;
  assert.deepEqual(env, {});
  await report(0, 1000);
  await report(1000, 41000);
  await report(42000, 41000);
  assert.equal(sent.length, 0);
  const started = report(42000, 42000);
  await report(43000, 43000);
  assert.deepEqual(sent, ['/run/test']);
  pending.resolve();
  await started;
  await report(42000, 44000);
  await report(41000, 45000);
  assert.equal(sent.length, 1);
  await report(54000, 55000);
  assert.equal(sent.length, 2);
});
