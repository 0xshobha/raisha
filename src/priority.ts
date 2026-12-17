import { z } from 'zod';
import crypto from 'node:crypto';
import {
  agent,
  createOmega,
  createProviderFromModel,
  defineWorkflow,
  inputStep,
  agentStep,
  outputStep,
  AgentWorkflowRunner,
} from '@future-agi/omega-core';

export type Load = {
  due: number;
  open: number;
  priority: number;
  reviews: number;
  interruptions: number;
};

const splitGoal =
  'Turn the owner goal into 3 to 6 concrete, ordered tasks. Each starts with a verb, under 130 characters. Return only a JSON array of plain strings. No code, tools, links, credentials, or claim that work has been done.';
const recommendation = z
  .object({
    first: z.enum(['due', 'priority', 'review', 'task', 'clear']),
    minutes: z.number().int().min(0).max(30).multipleOf(5),
  })
  .strict();

function choices({ due, open, priority, reviews }: Load) {
  if (due) return ['due'];
  const available = [];
  if (reviews) available.push('review');
  if (priority) available.push('priority');
  else if (open) available.push('task');
  return available.length ? available : ['clear'];
}

export function parsePlan(text: string, load: Load) {
  const { first, minutes } = recommendation.parse(modelJson(text));
  if (!choices(load).includes(first) || (first === 'clear') !== (minutes === 0))
    throw Error('Invalid focus block');
  if (first === 'clear') return 'No open tasks or reviews. Leave this block free.';
  const actions = {
    due: 'start with the earliest overdue task',
    priority: 'work on one starred task',
    review: 'review one pending change before deciding whether to accept it',
    task: 'choose one open task and identify its next step',
  };
  return 'Take ' + minutes + ' minutes to ' + actions[first] + '.';
}
export const goalInput = z.object({ goal: z.string().trim().min(1).max(450) }).strict();

function modelJson(text: string): unknown {
  if (text.length > 8192) throw Error('Task list too long');
  let contents = text.trim();
  const fence = '```';
  if (contents.startsWith(fence)) {
    if (!contents.endsWith(fence)) throw Error('Incomplete task list');
    contents = contents.slice(fence.length, -fence.length).replace(/^json/i, '').trim();
  }
  return JSON.parse(contents);
}

export function parseDraft(text: string) {
  const titles = z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(160)
        .refine((t) => !/[<>]|\p{Cc}|https?:\/\//iu.test(t)),
    )
    .min(3)
    .max(6)
    .parse(modelJson(text));
  if (new Set(titles.map((t) => t.toLowerCase())).size !== titles.length) throw Error('Duplicate tasks');
  return titles;
}

export async function draftGoal(input: unknown, external?: AbortSignal) {
  const { goal } = goalInput.parse(input);
  return parseDraft(await runPlanner(splitGoal, { goal }, external));
}
export async function plan(load: Load, external?: AbortSignal) {
  const { due, open, priority, reviews, interruptions } = load;
  const guide =
    'Pick the first focus block for a release owner. Favor shorter blocks after interruptions. Return only JSON with keys "first" and "minutes". Choose first from ' +
    JSON.stringify(choices(load)) +
    '. Set minutes to 0 for clear, otherwise choose 5, 10, 15, 20, 25 or 30. No extra keys.';
  return parsePlan(
    await runPlanner(guide, { due, open, priority, reviews, interruptions }, external),
    load,
  );
}

async function runPlanner(
  instructions: string,
  runInput: Record<string, number | string>,
  external?: AbortSignal,
): Promise<string> {
  const model = 'google:gemini-2.5-flash';
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is required for the planning agent.');
  }

  const planner = agent({
    id: 'planner',
    name: 'planner',
    model,
    instructions,
    tools: [],
  });

  const app = createOmega({
    providers: [createProviderFromModel(model, { retry: false })],
    tools: [],
  });

  const workflow = defineWorkflow({
    name: 'goal' in runInput ? 'goal-draft' : 'release-plan',
    steps: [
      inputStep(),
      agentStep('plan', planner, {
        input: JSON.stringify(runInput),
      }),
      outputStep('final', { inputFrom: 'nodes.plan.content' }),
    ],
  });

  const runner = new AgentWorkflowRunner({
    runtime: app.runtime,
    agents: [planner.spec],
  });

  const runId = crypto.randomUUID();

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 45000);

  try {
    const result = await runner.run(workflow.workflow, {
      sessionId: runId,
      input: runInput,
      signal: external ? AbortSignal.any([controller.signal, external]) : controller.signal,
    });
    if (result.status !== 'succeeded') {
      const reason = result.steps.find((s) => s.error)?.error;
      throw new Error(reason ?? 'Planning workflow failed.');
    }
    if (typeof result.output !== 'string' || !result.output.trim()) {
      throw new Error('Blank planning response received.');
    }
    return result.output.trim();
  } finally {
    clearTimeout(timeoutId);
  }
}
