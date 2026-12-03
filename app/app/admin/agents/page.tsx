import type { Metadata } from "next";
import Link from "next/link";
import { Bot, Lock } from "lucide-react";
import { Badge, Card, PageHeader } from "@/components/ui";
import { AGENTS } from "@/lib/agents";
import { requireAdmin } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Agents" };

async function salesStats() {
  const db = supabaseAdmin();
  const today = new Date();
  today.setHours(23, 59, 59, 999);
  const [all, due, drafts] = await Promise.all([
    db.from("sales_prospects").select("id", { count: "exact", head: true }),
    db.from("sales_prospects").select("id", { count: "exact", head: true }).lte("next_action_at", today.toISOString()).not("stage", "in", "(paid,lost)"),
    db.from("sales_touches").select("id", { count: "exact", head: true }).is("sent_at", null),
  ]);
  if (all.error) return null; // migration 0018 not applied yet
  return [`${all.count ?? 0} prospects`, `${due.count ?? 0} due today`, `${drafts.count ?? 0} drafts to send`];
}

export default async function AgentsPage() {
  await requireAdmin();
  const stats: Record<string, string[] | null> = { sales: await salesStats().catch(() => null) };
  return (
    <div>
      <PageHeader title="Agents" sub="Internal tools that work for Botly itself. Only super admins can see them; customers never do." />
      <div className="grid gap-4 md:grid-cols-2">
        {AGENTS.map((a) => (
          <Link key={a.key} href={a.href} className="block rounded-xl transition hover:-translate-y-0.5">
            <Card title={a.name} actions={<Badge tone="gray"><Lock className="mr-1 inline h-3 w-3" />Super admin</Badge>}>
              <div className="grid gap-3">
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-brand-50 text-brand-700"><Bot className="h-4 w-4" /></span>
                  <p className="text-[13.5px] text-zinc-600">{a.summary}</p>
                </div>
                <p className="text-[12.5px] text-zinc-500">{stats[a.key]?.join(" · ") ?? "Not set up yet: run its migration."}</p>
                <p className="text-[12px] text-zinc-400">Code: <code className="font-mono">{a.folder}</code></p>
              </div>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
