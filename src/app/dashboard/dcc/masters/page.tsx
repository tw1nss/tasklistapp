import { redirect } from "next/navigation";
import { isAdminRole } from "@/lib/constants";
import { getAuthenticatedUser } from "@/lib/session";
import { DccMastersClient } from "./dcc-masters-client";

export const dynamic = "force-dynamic";

export default async function DccMastersPage() {
  const user = await getAuthenticatedUser();
  if (!user || !isAdminRole(user.role)) {
    redirect("/my-tasks");
  }

  return <DccMastersClient />;
}

