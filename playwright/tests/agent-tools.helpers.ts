import type { Page } from '@playwright/test';

type Tool = { name: string; execute: (args: unknown) => Promise<{ content: { text: string }[] }> };
type AgentWindow = { agentTools: Map<string, Tool> };

/** Gives the page a fake model-context API. Call it before the page opens. */
export const installAgentTools = (page: Page) =>
  page.addInitScript(() => {
    const tools = new Map<string, Tool>();
    (window as unknown as AgentWindow).agentTools = tools;
    Object.defineProperty(document, 'modelContext', {
      value: {
        registerTool: (tool: Tool, { signal }: { signal: AbortSignal }) => {
          tools.set(tool.name, tool);
          signal.addEventListener('abort', () => tools.get(tool.name) === tool && tools.delete(tool.name));
        },
      },
    });
  });

/** The tools the forms offer to an agent in the browser now. */
export const toolNames = (page: Page) =>
  page.evaluate(() => [...(window as unknown as AgentWindow).agentTools.keys()]);

export const callTool = (page: Page, name: string, args: Record<string, string> = {}) =>
  page.evaluate(
    async ([tool, input]) => (await (window as unknown as AgentWindow).agentTools.get(tool)?.execute(input))?.content[0]?.text,
    [name, args] as const,
  );
