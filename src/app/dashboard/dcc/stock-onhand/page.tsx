import { redirect } from "next/navigation";
import { isAdminRole } from "@/lib/constants";
import { getAuthenticatedUser } from "@/lib/session";
import { StockOnhandClient } from "./stock-onhand-client";

export const dynamic = "force-dynamic";

export default async function DccStockOnhandPage() {
  const user = await getAuthenticatedUser();
  if (!user || !isAdminRole(user.role)) {
    redirect("/my-tasks");
  }

  const isAllDivisions = user.divisiAkses === "ALL";
  const allowedDivisionId = isAllDivisions
    ? user.divisionId
    : user.divisiAkses || user.divisionId;

  return (
    <StockOnhandClient
      isAllDivisions={isAllDivisions}
      allowedDivisionId={allowedDivisionId}
    />
  );
}

