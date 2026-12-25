// Google's Antigravity says things in its own way. This turns what it sends into what the hooks expect, and back.
// Its guide to hooks: https://antigravity.google/docs/hooks
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { HookInput } from './hooks.ts';

export interface AntigravityInput {
  hookEventName?: string;
  conversationId?: string;
  /** The chat this one belongs to. A helper has its own chat, inside the one that started it. */
  rootConversationId?: string;
  workspacePaths?: string[];
  cwd?: string;
  transcriptPath?: string;
  lastUserInput?: string;
  /** Why the AI stopped. */
  terminationReason?: string;
  /** False while something the AI started is still running. The AI carries on after that. */
  fullyIdle?: boolean;
  continuationActive?: boolean;
}

/** The AI stopped because it had nothing left to do, not because of a limit, an error or the person. */
const FINISHED = 'NO_TOOL_CALL';

/** `isNew` says whether this chat hasn't seen the person's message yet: Antigravity runs the same hook before every answer and every step. */
export function fromAntigravity(input: AntigravityInput, isNew: (chat: string | undefined, message: string) => boolean): HookInput {
  const { hookEventName: event, conversationId: chat, lastUserInput: prompt = '' } = input;
  const isHelper = !!input.rootConversationId && input.rootConversationId !== chat;
  return {
    hook_event_name: event === 'PreInvocation' ? (isNew(chat, prompt) ? 'UserPromptSubmit' : 'PreToolUse') : event,
    session_id: chat,
    cwd: input.cwd || undefined,
    workspace_roots: input.workspacePaths,
    transcript_path: input.transcriptPath?.replace(/^~(?=[\\/])/, homedir()),
    prompt,
    stop_hook_active: input.continuationActive,
    status: input.terminationReason === FINISHED && input.fullyIdle !== false && !isHelper ? 'completed' : 'aborted',
  };
}

/** Text for the AI, put into the chat before it answers. */
export const toldToAntigravity = (text: string): string => JSON.stringify(text ? { injectSteps: [{ systemMessage: { systemMessage: text } }] } : {});
export const sentBackToAntigravity = (reason?: string): string => JSON.stringify(reason ? { decision: 'continue', reason } : { decision: 'stop' });

export const ANTIGRAVITY_FOLDERS = ['antigravity', 'antigravity-cli', 'antigravity-ide'].map((name) => join(homedir(), '.gemini', name));
