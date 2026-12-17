import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
export function freshBeat(beat: number, now: number) {
  return beat > 0 && beat <= now && now - beat < 40000;
}

async function notify(socket: string) {
  await run('/usr/bin/systemd-notify', ['WATCHDOG=1'], {
    env: { NOTIFY_SOCKET: socket },
    timeout: 3000,
  });
}

// Only the server entry point consumes these variables. Never pass the socket to a shift.
export function watchdog(env: NodeJS.ProcessEnv, send = notify) {
  const { NOTIFY_SOCKET: socket, WATCHDOG_PID: pid, WATCHDOG_USEC: interval } = env;
  delete env.NOTIFY_SOCKET;
  delete env.WATCHDOG_PID;
  delete env.WATCHDOG_USEC;
  if (!socket || (pid && pid !== String(process.pid)) || !(Number(interval) > 0)) return;
  let pending = false;
  let last = 0;
  return async (beat: number, now: number) => {
    if (pending || beat <= last || !freshBeat(beat, now)) return;
    pending = true;
    try {
      await send(socket);
      last = beat;
    } catch {
      console.warn('Could not notify the service watchdog.');
    } finally {
      pending = false;
    }
  };
}
