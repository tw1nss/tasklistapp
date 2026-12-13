import { InvalidSessionCard } from "@/components/invalid-session-card";
import { getAuthenticatedUser } from "@/lib/session";
import { MyTasksClient } from "./my-tasks-client";

export const dynamic = "force-dynamic";

export default async function MyTasksPage() {
  const user = await getAuthenticatedUser();

  if (!user) {
    return <InvalidSessionCard />;
  }

  return (
    <MyTasksClient
      user={{
        id: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
        divisionName: user.division.name,
      }}
    />
  );
}
