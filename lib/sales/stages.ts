// Pipeline stages, same order as the `prospect_stage` enum. Pure: safe for browser code.
export const STAGES = [
  'found', 'qualified', 'demo_ready', 'pitched', 'opened', 'replied', 'call', 'trial', 'paid', 'lost',
] as const;
export type Stage = (typeof STAGES)[number];

/**
 * Move a prospect forward only. Automatic moves (qualify, mark sent, outcomes) never go
 * backwards and never touch a closed prospect (paid/lost). 'lost' is allowed from any open stage.
 */
export function advanceStage(current: Stage, target: Stage): Stage {
  if (current === 'paid' || current === 'lost') return current;
  if (target === 'lost') return 'lost';
  return STAGES.indexOf(target) > STAGES.indexOf(current) ? target : current;
}

/** WhatsApp only after the clinic opted in or replied first (CLAUDE.md rule 2). */
export function whatsappAllowed(stage: Stage, outcomes: (string | null)[]): boolean {
  return ['replied', 'call', 'trial', 'paid'].includes(stage) || outcomes.includes('replied');
}
