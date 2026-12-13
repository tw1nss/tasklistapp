import { redirect } from "next/navigation";
import { InvalidSessionCard } from "@/components/invalid-session-card";
import { isAdminRole } from "@/lib/constants";
import { getAuthenticatedUser } from "@/lib/session";
import { DashboardClient } from "./dashboard-client";

export const dynamic = "force-dynamic";

export default async function DashboardHomePage() {
  const user = await getAuthenticatedUser();

  if (!user) {
    return <InvalidSessionCard />;
  }

  if (!isAdminRole(user.role)) {
    redirect("/my-tasks");
  }

  const isAllDivisions = user.divisiAkses === "ALL";
  const allowedDivisionId = isAllDivisions
    ? user.divisionId
    : user.divisiAkses || user.divisionId;

  return (
    <DashboardClient
      userName={user.name}
      userRole={user.role}
      divisionName={user.division.name}
      isAllDivisions={isAllDivisions}
      allowedDivisionId={allowedDivisionId}
    />
  );
}
