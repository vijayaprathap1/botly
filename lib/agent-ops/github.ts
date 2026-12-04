// GitHub calls made from the super admin: start the agents workflow ("Run now") and open an
// issue when an agent's proposed issue is approved. Needs GITHUB_AGENTS_TOKEN: a fine-grained
// token for this repo only, with Actions: read and write + Issues: read and write.

const API = "https://api.github.com";

export function githubConfig() {
  const token = process.env.GITHUB_AGENTS_TOKEN ?? "";
  const repo = process.env.GITHUB_AGENTS_REPO ?? "";
  const ref = process.env.GITHUB_AGENTS_REF || "main";
  return { token, repo, ref, ready: token.length > 20 && /^[\w.-]+\/[\w.-]+$/.test(repo) };
}

async function gh(path: string, init: { method: string; body?: unknown }) {
  const { token, repo, ready } = githubConfig();
  if (!ready) throw new Error("GitHub is not set up: add GITHUB_AGENTS_TOKEN and GITHUB_AGENTS_REPO (see .env.example)");
  const res = await fetch(`${API}/repos/${repo}${path}`, {
    method: init.method,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`GitHub ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.status === 204 ? null : ((await res.json()) as Record<string, unknown>);
}

/** Starts .github/workflows/agents.yml for one agent, optionally with a task for it. */
export async function dispatchAgent(agent: string, task: string) {
  const { ref } = githubConfig();
  await gh("/actions/workflows/agents.yml/dispatches", { method: "POST", body: { ref, inputs: { agent, task: task.slice(0, 2000) } } });
}

export async function createIssue(title: string, body: string, labels: string[]): Promise<string> {
  const r = await gh("/issues", { method: "POST", body: { title, body, labels } });
  return String(r?.html_url ?? "");
}

/**
 * Starts a pass of the agents workflow now (for one agent, or everything queued). Returns false
 * instead of throwing when GitHub is not set up: queued work then waits for the 07:00 pass.
 */
export async function startPass(agent = ""): Promise<boolean> {
  if (!githubConfig().ready) return false;
  await dispatchAgent(agent, "");
  return true;
}

export type JobProgress = {
  name: string; status: string; conclusion: string | null; started_at: string | null; html_url: string;
  steps: { name: string; status: string; conclusion: string | null }[];
};

// Workflow plumbing steps the founder does not need to see in the progress view.
const NOISE = /^(Set up job|Complete job|Post |Run actions\/|Run npm ci)/;

/** Jobs and steps of one agents workflow run (for the live progress view). Null if unavailable. */
export async function workflowRunJobs(runUrl: string | null): Promise<JobProgress[] | null> {
  const id = runUrl ? /\/actions\/runs\/(\d+)/.exec(runUrl)?.[1] : null;
  if (!id || !githubConfig().ready) return null;
  try {
    const r = (await gh(`/actions/runs/${id}/jobs?per_page=50`, { method: "GET" })) as { jobs?: (JobProgress & { steps?: JobProgress["steps"] })[] } | null;
    return (r?.jobs ?? []).map((j) => ({
      name: j.name, status: j.status, conclusion: j.conclusion, started_at: j.started_at, html_url: j.html_url,
      steps: (j.steps ?? []).filter((s) => !NOISE.test(s.name)).map((s) => ({ name: s.name, status: s.status, conclusion: s.conclusion })),
    }));
  } catch {
    return null;
  }
}
