import type { Interval } from './pace.ts';

export const feeds = ['gmail', 'telegram', 'discord', 'slack'] as const;
export type SlackMatch = { owner: string; channel: string };
export type Feed = (typeof feeds)[number];
export type Job = Feed | 'brief' | 'check' | 'plan';
export type Task = {
  id: string;
  title: string;
  due: number | null;
  repeat: Interval;
  scheduledDue?: number;
  starred: boolean;
  note: string;
  source: Feed | 'local' | 'import';
  version: number;
  created: number;
  completed: number | null;
  archived: boolean;
  notified: boolean;
};
export type Routine = {
  enabled: boolean;
  next: number;
  period: number;
  failures: number;
  repliesSince?: number;
  contractAccess?: { digest: string; since: number };
  replyStatus?: string;
  replyId?: string;
  schedule?: { time: string; weekdays: boolean };
  finished?: number;
  result?: string;
  planBasis?: string;
  awaitingImportsUntil?: number;
  error?: string;
  retryAt?: number;
  check?: { at: number; error?: string };
  lease?: { id: string; until: number; started?: number; checking?: boolean; cancelled?: boolean };
};
export type Entry = { at: number; kind: Job | 'task'; detail: string; task?: string };
export type AgendaView = {
  tasks: Task[];
  jobs: Record<Job, Routine>;
  history: Entry[];
  beat: number;
  connected: Record<Feed, boolean>;
  model: boolean;
  vault: boolean;
  paired: boolean;
  desktopSaved: boolean;
  olderGmail?: boolean;
  alerts: {
    verified: boolean;
    enabled: boolean;
    latest?: { at: number; count: number; receipt: string | null };
  };
};
export const names: Record<Job, string> = {
  gmail: 'Gmail',
  telegram: 'Telegram',
  slack: 'Slack',
  discord: 'Discord',
  check: 'Contract watch',
  brief: 'Morning briefing',
  plan: 'Focus plan',
};

export const defaultSchedule = { time: '08:00', weekdays: false };
