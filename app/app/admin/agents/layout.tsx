import { requireAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Every agent is super admin only. Owners are redirected to /app by requireAdmin. */
export default async function AgentsLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return children;
}
