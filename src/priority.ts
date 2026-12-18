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
const guide =
  'Provide a focused specific plain 30-word plan for a release owner. Due and priority counts can overlap and are subsets of open tasks. Treat review decisions separately. Suggest what to tackle first and a time box. No tool use, no links, no invented tasks or claims.';
export const goalInput = z.object({ goal: z.string().trim().min(1).max(450) }).strict();

export function parseDraft(text: string) {
  if (text.length > 8192) throw Error('Task list too long');
  let contents = text.trim();
  const fence = '```';
  if (contents.startsWith(fence)) {
    if (!contents.endsWith(fence)) throw Error('Incomplete task list');
    contents = contents.slice(fence.length, -fence.length).replace(/^json/i, '').trim();
  }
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
    .parse(JSON.parse(contents));
  if (new Set(titles.map((t) => t.toLowerCase())).size !== titles.length) throw Error('Duplicate tasks');
  return titles;
}

export async function draftGoal(input: unknown, external?: AbortSignal) {
  const { goal } = goalInput.parse(input);
  return parseDraft(await runPlanner(splitGoal, { goal }, external));
}
export async function plan(load: Load, external?: AbortSignal) {
  const { due, open, priority, reviews, interruptions } = load;
  return (await runPlanner(guide, { due, open, priority, reviews, interruptions }, external)).slice(0, 500);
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
    providers: [createProviderFromModel(model)],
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
