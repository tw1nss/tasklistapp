import { redirect } from "next/navigation";
import { getDefaultRedirectForRole } from "@/lib/auth";
import { getServerSession } from "@/lib/session";

export default async function HomePage() {
  const session = await getServerSession();
  if (!session) {
    redirect("/login");
  }
  redirect(getDefaultRedirectForRole(session.role));
}

