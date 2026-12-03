// Internal agents for the super admin (not customer-facing). Each one lives in agents/<key>
// (its code + instructions for Claude Code) and has a dashboard at /app/admin/agents/<key>.

export type AgentDef = {
  key: string;
  name: string;
  summary: string;
  href: string;
  folder: string;
};

export const AGENTS: AgentDef[] = [
  {
    key: "sales",
    name: "Sales agent",
    summary: "Finds dental clinics on Google Maps, scores them from their own website, builds a Botly demo, drafts pitches you send by hand, and tracks follow-ups.",
    href: "/app/admin/agents/sales",
    folder: "agents/sales",
  },
];
