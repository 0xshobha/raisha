import type { Task } from './agenda-types.ts';
import { morning } from './time.ts';

function priority(t: Task, now: number, endOfDay: number) {
  if (t.due !== null && t.due <= now) return 0;
  if (t.starred) return 1;
  if (t.due === null) return 3;
  return t.due < endOfDay ? 2 : 4;
}
const reasons = ['Due now', 'Starred', 'Due today', 'Oldest unscheduled'];
export function focus(tasks: Task[], now: number) {
  const endOfDay = morning(now, 0);
  return tasks
    .filter((t) => !t.archived && !t.completed)
    .map((task) => ({ task, rank: priority(task, now, endOfDay) }))
    .filter(({ rank }) => rank < reasons.length)
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        (a.task.due ?? Infinity) - (b.task.due ?? Infinity) ||
        a.task.created - b.task.created ||
        a.task.id.localeCompare(b.task.id),
    )
    .slice(0, 3)
    .map(({ task, rank }, i) => ({ task, reason: reasons[rank], minutes: [10, 15, 20][i] }));
}

export function spoken(tasks: Task[], now: number, reviews: number): string {
  const open = tasks.filter((t) => t.completed === null && !t.archived);
  const due = open.filter((t) => t.due !== null && t.due <= now).length;
  const titles = focus(tasks, now).map(({ task, minutes }, index) => {
    const title = task.title
      .replace(/[^a-zA-Z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 160);
    return (
      ['First', 'Next', 'Then'][index] +
      ', ' +
      minutes +
      ' minutes. ' +
      (title || 'Check the title in your agenda') +
      '.'
    );
  });
  const intro =
    'You have ' +
    open.length +
    ' open ' +
    (open.length === 1 ? 'task' : 'tasks') +
    '. ' +
    due +
    ' due. ' +
    reviews +
    ' ' +
    (reviews === 1 ? 'patch needs' : 'patches need') +
    ' your review.';
  return [intro, ...titles].join(' ');
}
