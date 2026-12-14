import { InvalidSessionCard } from "@/components/invalid-session-card";
import { StaffDccReportClient } from "@/components/my-tasks/staff-dcc-report-client";
import { addDaysToWibDate, formatWibDate } from "@/lib/date-time";
import { getAuthenticatedUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function MyTasksReportPage() {
  const user = await getAuthenticatedUser();

  if (!user) {
    return <InvalidSessionCard />;
  }

  const todayWib = formatWibDate(new Date());
  const defaultStartWib = addDaysToWibDate(todayWib, -6);

  return (
    <StaffDccReportClient
      user={{
        id: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
        divisionName: user.division.name,
      }}
      defaultStartDate={defaultStartWib}
      defaultEndDate={todayWib}
    />
  );
}

