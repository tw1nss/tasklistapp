import { redirect } from "next/navigation";
import { isAdminRole } from "@/lib/constants";
import { getAuthenticatedUser } from "@/lib/session";
import { DccTasksClient } from "./dcc-tasks-client";

export const dynamic = "force-dynamic";

export default async function DashboardDccTasksPage() {
  const user = await getAuthenticatedUser();
  if (!user || !isAdminRole(user.role)) {
    redirect("/my-tasks");
  }

  const isAllDivisions = user.divisiAkses === "ALL";
  const allowedDivisionId = isAllDivisions
    ? user.divisionId
    : user.divisiAkses || user.divisionId;

  return (
    <DccTasksClient
      isAllDivisions={isAllDivisions}
      allowedDivisionId={allowedDivisionId}
    />
  );
}
