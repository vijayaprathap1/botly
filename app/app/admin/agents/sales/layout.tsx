import type { Metadata } from "next";
import Link from "next/link";
import { Notice, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { SalesTabs } from "./client";

export const metadata: Metadata = { title: "Sales agent" };
export const dynamic = "force-dynamic";

/** Sales pipeline: super admin only. Customers (owners) are redirected by requireAdmin. */
export default async function SalesLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  const { error } = await supabaseAdmin().from("sales_runs").select("id").limit(1);
  return (
    <div>
      <Link href="/app/admin/agents" className="text-[13px] text-zinc-500 hover:text-zinc-900">← Agents</Link>
      <PageHeader title="Sales agent" sub="Find dental clinics, score them from their own website, build a Botly demo, pitch by hand and follow up. Nothing here sends a message." />
      <SalesTabs />
      {error ? (
        <Notice tone="red">
          The sales tables aren&apos;t set up yet: run <code className="font-mono text-[12px]">supabase/migrations/0018_sales_pipeline.sql</code> in the Supabase SQL editor, then reload this page.
        </Notice>
      ) : children}
    </div>
  );
}
