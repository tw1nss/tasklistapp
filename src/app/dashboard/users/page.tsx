import { redirect } from "next/navigation";
import { isAdminRole } from "@/lib/constants";
import { getAuthenticatedUser } from "@/lib/session";
import { UsersClient } from "./users-client";

export const dynamic = "force-dynamic";

export default async function DashboardUsersPage() {
  const user = await getAuthenticatedUser();
  if (!user || !isAdminRole(user.role)) {
    redirect("/my-tasks");
  }

  const isAllDivisions = user.divisiAkses === "ALL";
  const allowedDivisionId = isAllDivisions
    ? user.divisionId
    : user.divisiAkses || user.divisionId;

  return (
    <UsersClient
      currentUserId={user.id}
      isAllDivisions={isAllDivisions}
      allowedDivisionId={allowedDivisionId}
    />
  );
}

