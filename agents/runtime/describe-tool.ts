// Turns a Claude Code tool call into one short progress line. Kept here, with no imports, so the
// workflow can copy the live-progress reporter out of the checkout before an agent edits code:
// the reporter runs next to the Claude token and must never run code an agent wrote.

/** One readable line for a Claude Code tool call (paths only, no file contents). */
export function describeTool(name: string, input: Record<string, unknown>, root = ""): string {
  const s = (k: string) => (typeof input[k] === "string" ? String(input[k]) : "");
  const base = root.replace(/\\/g, "/").replace(/\/+$/, "");
  const short = (p: string) => {
    const f = p.replace(/\\/g, "/");
    return base && f.toLowerCase().startsWith(`${base.toLowerCase()}/`) ? f.slice(base.length + 1) : f;
  };
  switch (name) {
    case "Read": return `Reading ${short(s("file_path"))}`;
    case "Write": return `Writing ${short(s("file_path"))}`;
    case "Edit":
    case "MultiEdit": return `Editing ${short(s("file_path"))}`;
    case "Grep": return `Searching for “${s("pattern").slice(0, 80)}”${s("path") ? ` in ${short(s("path"))}` : ""}`;
    case "Glob": return `Listing ${s("pattern").slice(0, 80)}`;
    case "WebSearch": return `Searching the web: ${s("query").slice(0, 120)}`;
    case "WebFetch": return `Opening ${s("url").slice(0, 160)}`;
    case "Bash": return `Running ${s("command").slice(0, 120)}`;
    case "TodoWrite": return "Updating its plan";
    default: return `Using ${name}`;
  }
}
