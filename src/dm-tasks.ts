import { examples } from '../service/examples.ts';
import { check } from '../service/check.ts';
import { createHash } from 'node:crypto';
import type { Task } from './agenda-types.ts';
import { focus } from './focus.ts';
import type { Reply } from './dm.ts';
import { nextDaily, routineTime } from './time.ts';

type Action = 'done' | 'star' | 'unstar' | 'snooze' | 'tomorrow' | 'once';
type Change = (task: Task, op: 'complete' | 'star' | 'snooze' | 'tomorrow' | 'once') => void;
type Item = { text: string; sent?: number };
type Draft = { title: string; due?: number; repeat?: 'daily' | 'weekdays' };
const help =
  'Try !example delivery, !example retry, !example billing or !example pages for a recorded walkthrough. Send !check or !voice check for an approved local check. Send !plan for focus blocks, !voice plan to hear them, !brief for counts, !voice for audio or !tasks for open references. Try !tasks 2, !tasks due, !tasks starred or !tasks repeat. Use !once with a reference to stop repeating and keep the current deadline. Use !done, !star, !unstar, !snooze or !tomorrow with a reference. Try “Remind me in 30 minutes to check the build” or “Remind me every weekday at 09:00 to review” (IST).';
const missing = 'No matching open task. Check !tasks for current references.';
const recurring = /^remind me every (day|weekday) at ((?:[01]\d|2[0-3]):[0-5]\d) to (.+)$/i;
const duration = /^remind me in ([1-9]\d{0,4}) (minute|hour|day)s? to (.+)$/i;
const action = /^!(done|star|unstar|snooze|tomorrow|once) ([a-f0-9]{8})$/i;

function reference(task: Task) {
  return createHash('sha256')
    .update(task.id + ':' + task.version)
    .digest('hex')
    .slice(0, 8);
}
function line(task: Task) {
  return (
    reference(task) +
    ' · ' +
    (task.starred ? 'starred · ' : '') +
    (task.repeat !== 'once' ? task.repeat + ' · ' : '') +
    (task.due ? 'due ' + routineTime(task.due) : 'added ' + routineTime(task.created))
  );
}

const taskQuery = /^!tasks(?: (due|starred|repeat))?(?: ([1-9]\d{0,2}))?$/;
function taskPage(open: Task[], at: number, query: string) {
  const match = taskQuery.exec(query);
  if (!match) return ['Use !tasks, !tasks 2 or a filter like !tasks repeat 2.'];
  const [, filter, index] = match;
  const page = Number(index ?? 1);
  const entries = open.filter((t) => {
    if (filter === 'due') return t.due !== null && t.due <= at;
    if (filter === 'repeat') return t.repeat !== 'once';
    if (filter === 'starred') return t.starred;
    return true;
  });
  if (filter === 'due' || filter === 'repeat')
    entries.sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity));
  const command = filter ? '!tasks ' + filter : '!tasks';
  const pages = Math.ceil(entries.length / 5);
  if (!pages) return ['No matching open tasks.'];
  if (page > pages) return ['Last page is ' + pages + '. Try ' + command + ' ' + pages + '.'];
  const rows = entries.slice((page - 1) * 5, page * 5).map(line);
  if (pages > 1)
    rows.unshift(
      'Page ' + page + ' of ' + pages + (page < pages ? ' · Next ' + command + ' ' + (page + 1) : ''),
    );
  return rows;
}

// Only tasks linked to this exact connection are passed here. No titles go into replies.
export class ChatBatch {
  private readonly notes: string[] = [];
  private voice = false;
  private requested = false;
  private list?: string;
  private checkSent?: number;
  private example?: (typeof examples)[number];
  private planning = false;
  private showHelp = false;
  constructor(
    private readonly tasks: Task[],
    private readonly since: number,
    private readonly telegram: boolean,
  ) {}
  private update(op: Action, ref: string, change: Change) {
    const matches = this.tasks.filter((t) => !t.completed && !t.archived && reference(t) === ref);
    if (matches.length !== 1) return missing;
    const [task] = matches;
    if (op === 'once') {
      if (task.repeat === 'once') return 'Already a one-time task ' + line(task);
      change(task, 'once');
      return 'Repeat stopped. ' + line(task);
    }
    if (op === 'star' || op === 'unstar') {
      if (task.starred !== (op === 'star')) change(task, 'star');
      return (task.starred ? 'Starred ' : 'Unstarred ') + line(task);
    }
    change(task, op === 'done' ? 'complete' : op);
    if (task.completed) return 'Completed ' + ref + '.';
    return (op === 'done' ? 'Next occurrence ' : 'Rescheduled ') + line(task);
  }
  accept(item: Item, change: Change): Draft | undefined {
    const text = item.text,
      cmd = text.toLowerCase();
    const sent = item.sent ?? 0;
    const control =
      /^!(example|check|plan|voice|brief|tasks|help|done|star|unstar|snooze|tomorrow|once)(?:\s|$)/i.test(
        text,
      );
    const cutoff = control && this.telegram ? Math.floor(this.since / 1000) * 1000 : this.since;
    if (sent < cutoff) return control ? undefined : { title: text };
    const example = examples.find((item) => cmd === '!example ' + item.id);
    if (example) {
      this.example = example;
      return;
    }
    if (cmd === '!check' || cmd === '!voice check') {
      this.checkSent = Math.max(this.checkSent ?? 0, sent);
      if (cmd === '!voice check') this.voice = true;
      return;
    }
    this.requested = true;
    if (control) {
      const match = action.exec(cmd);
      if (match) this.notes.push(this.update(match[1] as Action, match[2], change));
      else if (cmd === '!plan' || cmd === '!voice plan') {
        this.planning = true;
        if (cmd === '!voice plan') this.voice = true;
      } else if (cmd === '!voice') this.voice = true;
      else if (/^!tasks(?:\s|$)/.test(cmd)) this.list = cmd;
      else if (cmd !== '!brief') this.showHelp = true;
      return;
    }
    const series = recurring.exec(text);
    if (series && series[3].trim()) {
      const weekdays = series[1].toLowerCase() === 'weekday';
      return {
        title: series[3].trim(),
        repeat: weekdays ? 'weekdays' : 'daily',
        due: nextDaily(sent, { time: series[2], weekdays }),
      };
    }
    if (/^remind me every /i.test(text))
      this.notes.push('Saved without a deadline. Use every day or every weekday at HH:MM in India.');
    const parsed = duration.exec(text);
    if (parsed) {
      const minutes = Number(parsed[1]) * ({ minute: 1, hour: 60, day: 1440 }[parsed[2].toLowerCase()] ?? 0);
      if (minutes <= 43200 && parsed[3].trim())
        return { title: parsed[3].trim(), due: Math.trunc(sent) + minutes * 60000 };
    }
    if (/^remind me in /i.test(text))
      this.notes.push('Saved as plain text without a deadline. Use 1 minute to 30 days.');
    return { title: text };
  }
  added(task: Task) {
    this.tasks.unshift(task);
    if (task.created >= this.since) this.notes.push(line(task));
  }
  summary(at: number, count: number, partial = false): Reply | undefined {
    if (this.example) {
      const { id, title, csv, speech } = this.example;
      const report = check(csv);
      const text = ['Example · ' + title, report.message, report.formula, speech].filter(Boolean).join('\n');
      if (!this.requested && this.checkSent === undefined) return { example: id, voice: true, speech, text };
      this.notes.unshift(text);
      this.requested = true;
    }
    if (!this.requested)
      return this.checkSent === undefined
        ? undefined
        : { speech: '', text: '', voice: this.voice, checkSent: this.checkSent };
    const open = this.tasks.filter((t) => !t.archived && !t.completed);
    const due = open.filter((t) => t.due !== null && t.due <= at).length;
    const stars = open.filter((t) => t.starred).length;
    const saved = count ? 'Saved ' + count + (count === 1 ? ' task. ' : ' tasks. ') : '';
    let speech =
      saved +
      'Since tracking began in this chat, ' +
      open.length +
      ' open, ' +
      due +
      ' due now, ' +
      stars +
      ' starred.';
    if (partial) speech += ' More messages may be waiting for the next sync.';
    const notes = this.notes.slice(0, 4);
    if (this.notes.length > 4) notes.push('More updates in Today.');
    if (this.planning) {
      const blocks = focus(open, at);
      if (!blocks.length) speech += ' Nothing to work on right now.';
      for (const [i, { task, reason, minutes }] of blocks.entries()) {
        speech += ' ' + ['First', 'Next', 'Then'][i] + ', ' + minutes + ' minutes. ' + reason + '.';
        notes.push(minutes + ' min · ' + line(task));
      }
    }
    if (this.list) notes.unshift(...taskPage(open, at, this.list));
    return {
      voice: this.voice,
      checkSent: this.checkSent,
      speech,
      text: [speech, ...notes, this.showHelp ? help : ''].filter(Boolean).join('\n').slice(0, 1000),
    };
  }
}
