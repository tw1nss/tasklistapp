import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/session";
import { TemplatesClient } from "./templates-client";

export const dynamic = "force-dynamic";

export default async function DashboardTemplatesPage() {
  const user = await getAuthenticatedUser();
  if (!user || user.role !== "LEADER_SPV") {
    redirect("/my-tasks");
  }

  const isAllDivisions = user.divisiAkses === "ALL";
  const allowedDivisionId = isAllDivisions
    ? user.divisionId
    : user.divisiAkses || user.divisionId;

  return (
    <TemplatesClient
      isAllDivisions={isAllDivisions}
      allowedDivisionId={allowedDivisionId}
    />
  );
}

