import { redirect } from "next/navigation";
import { isAdminRole } from "@/lib/constants";
import { getAuthenticatedUser } from "@/lib/session";
import { DccSettingsClient } from "./dcc-settings-client";

export const dynamic = "force-dynamic";

export default async function DccSettingsPage() {
  const user = await getAuthenticatedUser();
  if (!user || !isAdminRole(user.role)) {
    redirect("/my-tasks");
  }

  return <DccSettingsClient />;
}

