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

export async function plan(load: Load, external?: AbortSignal): Promise<string> {
  const model = 'google:gemini-2.5-flash';
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is required for the planning agent.');
  }

  const planner = agent({
    id: 'planner',
    name: 'planner',
    model,
    instructions:
      'Provide a focused specific plain 30-word plan for a release owner. Due and priority counts can overlap and are subsets of open tasks. Treat review decisions separately. Suggest what to tackle first and a time box. No tool use, no links, no invented tasks or claims.',
    tools: [],
  });

  const app = createOmega({
    providers: [createProviderFromModel(model)],
    tools: [],
  });

  const workflow = defineWorkflow({
    name: 'release-plan',
    steps: [
      inputStep(),
      agentStep('plan', planner, {
        input: `Due: ${load.due}, Open: ${load.open}, Priority: ${load.priority}, Reviews: ${load.reviews}, Interruptions: ${load.interruptions}`,
      }),
      outputStep('final', { inputFrom: 'nodes.plan.content' }),
    ],
  });

  const runner = new AgentWorkflowRunner({
    runtime: app.runtime,
    agents: [planner.spec],
  });

  const runId = crypto.randomUUID();
  const runInput = {
    due: load.due,
    open: load.open,
    priority: load.priority,
    reviews: load.reviews,
    interruptions: load.interruptions,
  };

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
    return result.output.trim().slice(0, 500);
  } finally {
    clearTimeout(timeoutId);
  }
}
