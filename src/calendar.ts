import type { Task } from './agenda-types.ts';

function escapeText(str: string): string {
  return str
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n?|\n/g, '\\n')
    .replace(/\p{Cc}/gu, ' ');
}

function formatDate(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 19).replaceAll(/[-:]/g, '') + 'Z';
}

function foldLine(line: string): string {
  const encoder = new TextEncoder();
  let bytes = 0,
    result = '';
  for (const c of line) {
    const size = encoder.encode(c).length;
    if (bytes + size > 75) {
      result += '\r\n ';
      bytes = 1;
    }
    bytes += size;
    result += c;
  }
  return result;
}

export function calendar(tasks: Task[], now: number): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Raisha//Calendar Export//EN',
    'CALSCALE:GREGORIAN',
  ];

  const nowStr = formatDate(now);

  for (const task of tasks) {
    if (task.archived || task.completed !== null || task.due === null) {
      continue;
    }

    const start = task.due;
    const end = start + 25 * 60 * 1000; // 25 minutes duration
    const startStr = formatDate(start);
    const endStr = formatDate(end);
    const uid = `${task.id}@raisha.local`;
    const summary = escapeText(task.title);
    const sequence = task.version;

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${nowStr}`);
    lines.push(`DTSTART:${startStr}`);
    lines.push(`DTEND:${endStr}`);
    lines.push(`SUMMARY:${summary}`);
    lines.push(`SEQUENCE:${sequence}`);

    // VALARM 5 minutes before
    lines.push('BEGIN:VALARM');
    lines.push('TRIGGER:-PT5M');
    lines.push('ACTION:DISPLAY');
    lines.push(`DESCRIPTION:${summary}`);
    lines.push('END:VALARM');

    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');

  return lines.map(foldLine).join('\r\n') + '\r\n';
}
