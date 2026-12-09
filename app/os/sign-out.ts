"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function signOutOfOs() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/admin/login?next=/os");
}
