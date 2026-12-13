import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/dashboard-shell";
import { InvalidSessionCard } from "@/components/invalid-session-card";
import { getAuthenticatedUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  const user = await getAuthenticatedUser();

  if (!user) {
    return <InvalidSessionCard />;
  }

  if (user.role !== "LEADER_SPV") {
    redirect("/my-tasks");
  }

  return (
    <DashboardShell
      user={{
        id: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
        divisionId: user.divisionId,
        divisionName: user.division.name,
        divisiAkses: user.divisiAkses,
      }}
    >
      {children}
    </DashboardShell>
  );
}

