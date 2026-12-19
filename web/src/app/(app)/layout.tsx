import { redirect } from "next/navigation";
import { BottomNav } from "@/components/BottomNav";
import { AiFab } from "@/components/AiFab";
import { AppHeader } from "@/components/AppHeader";
import { AppMain } from "@/components/AppMain";
import { displayNameFromUser, isEmailAllowed } from "@/lib/auth";
import { createClient, getCurrentUser } from "@/lib/supabase/server";

/** Warm-instance cache of user IDs already registered in `public.users`. */
const verifiedProfileIds = new Set<string>();

async function ensureProfile(
  user: { id: string; email?: string | null; user_metadata?: Record<string, unknown> | null }
) {
  if (verifiedProfileIds.has(user.id)) return;

  const supabase = await createClient();
  const displayName = displayNameFromUser(user);

  const { data: existing } = await supabase
    .from("users")
    .select("id")
    .eq("id", user.id)
    .maybeSingle();
  if (existing?.id) {
    verifiedProfileIds.add(user.id);
    return;
  }

  const { error: rpcError } = await supabase.rpc("register_couple_user", {
    p_display_name: displayName,
  });
  if (rpcError) redirect("/denied");
  verifiedProfileIds.add(user.id);
}

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();

  if (!user) redirect("/login");
  if (!isEmailAllowed(user.email)) redirect("/denied");

  await ensureProfile(user);
  const name = displayNameFromUser(user);

  return (
    <div className="mx-auto min-h-dvh max-w-lg">
      <AppHeader name={name} />
      <AppMain>{children}</AppMain>
      <AiFab />
      <BottomNav />
    </div>
  );
}
