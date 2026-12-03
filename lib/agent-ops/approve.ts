import "server-only";
// What "Approve" does for each kind of proposed action. Called only from the super-admin
// approval queue after requireAdmin(). Nothing here sends an email or WhatsApp message:
// message drafts are copied and sent by hand, like the Sales agent's pitches.

import type { SupabaseClient } from "@supabase/supabase-js";
import { afterKnowledgeChange } from "@/lib/knowledge-sync";
import { estimateTokens } from "@/lib/tokens";
import { createIssue } from "./github";
import { GithubIssue, KbAnswer } from "./output";
import type { AgentApproval } from "./store";

export async function executeApproval(db: SupabaseClient, a: AgentApproval, userId: string, edits: { body?: string }): Promise<{ status: "done" | "approved"; result: string }> {
  const raw = { type: a.action_type, title: a.title, ...a.payload };
  switch (a.action_type) {
    case "kb_answer": {
      const p = KbAnswer.parse({ ...raw, ...(edits.body ? { answer: edits.body } : {}) });
      const { data: q } = await db.from("unanswered_questions").select("bot_id, status").eq("id", p.question_id).maybeSingle();
      if (!q || q.bot_id !== p.bot_id) throw new Error("The question no longer exists");
      if (q.status !== "open") throw new Error(`The question is already ${q.status}`);
      const content = `Q: ${p.question}\nA: ${p.answer}`;
      const { data: src, error } = await db
        .from("knowledge_sources")
        .insert({ bot_id: p.bot_id, type: "faq", title: p.question, content, status: "approved", token_count: estimateTokens(content), updated_by: userId })
        .select("id")
        .single();
      if (error || !src) throw new Error(error?.message ?? "Could not save the answer");
      await db.from("unanswered_questions").update({ status: "answered", answer_source_id: src.id }).eq("id", p.question_id).eq("bot_id", p.bot_id);
      await afterKnowledgeChange(p.bot_id);
      return { status: "done", result: "Added to the assistant's knowledge." };
    }
    case "github_issue": {
      const p = GithubIssue.parse({ ...raw, ...(edits.body ? { body: edits.body } : {}) });
      const url = await createIssue(p.title, `${p.body}\n\n---\n_Proposed by the ${a.agent_key} agent, approved in Botly super admin._`, [...new Set(["agent", ...(p.labels ?? [])])]);
      return { status: "done", result: url || "Issue created." };
    }
    case "message_draft":
      // Approved = ready to send by hand. "I sent it" marks it done.
      return { status: "approved", result: "Approved. Copy it, send it yourself, then press “I sent it”." };
    case "note":
      return { status: "done", result: "Noted." };
  }
}
