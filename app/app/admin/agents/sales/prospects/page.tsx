import { requireAdmin } from "@/lib/auth";
import { listProspects } from "@/lib/sales/store";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ProspectTable } from "../client";

export default async function ProspectsPage({ searchParams }: { searchParams: Promise<{ stage?: string }> }) {
  await requireAdmin();
  const [prospects, sp] = await Promise.all([listProspects(supabaseAdmin()), searchParams]);
  return <ProspectTable prospects={prospects} initialStage={sp.stage ?? ""} />;
}
