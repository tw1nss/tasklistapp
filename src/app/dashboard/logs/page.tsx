import { redirect } from "next/navigation";
import { LogsClient } from "@/app/dashboard/logs/logs-client";
import { isAdminRole } from "@/lib/constants";
import { getAuthenticatedUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function DashboardLogsPage() {
  const user = await getAuthenticatedUser();
  if (!user) {
    redirect("/login");
  }
  if (!isAdminRole(user.role)) {
    redirect("/my-tasks");
  }

  return <LogsClient canCleanOldLogs={user.divisiAkses === "ALL"} />;
}
