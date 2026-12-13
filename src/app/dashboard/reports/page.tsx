import { redirect } from "next/navigation";
import { isAdminRole } from "@/lib/constants";
import { addDaysToWibDate, formatWibDate } from "@/lib/date-time";
import { getAuthenticatedUser } from "@/lib/session";
import { ReportsClient } from "./reports-client";

export const dynamic = "force-dynamic";

export default async function DashboardReportsPage() {
  const user = await getAuthenticatedUser();
  if (!user || !isAdminRole(user.role)) {
    redirect("/my-tasks");
  }

  const isAllDivisions = user.divisiAkses === "ALL";
  const allowedDivisionId = isAllDivisions
    ? user.divisionId
    : user.divisiAkses || user.divisionId;

  const defaultEndDate = formatWibDate();
  const defaultStartDate = addDaysToWibDate(defaultEndDate, -29);

  return (
    <ReportsClient
      isAllDivisions={isAllDivisions}
      allowedDivisionId={allowedDivisionId}
      defaultStartDate={defaultStartDate}
      defaultEndDate={defaultEndDate}
    />
  );
}
