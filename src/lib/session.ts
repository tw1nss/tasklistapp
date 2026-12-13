import { cookies } from "next/headers";
import { verifySessionToken } from "@/lib/auth";
import {
  SESSION_COOKIE_NAME,
  USER_ROLES,
  type SessionPayload,
  type UserRole,
} from "@/lib/constants";
import { ensureSqlitePragmas, prisma } from "@/lib/prisma";

export interface SafeUser {
  id: string;
  name: string;
  username: string;
  role: UserRole;
  divisionId: string;
  divisiAkses: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  division: {
    id: string;
    name: string;
  };
}

export async function getServerSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return null;
  }
  return verifySessionToken(token);
}

export async function getAuthenticatedUser(): Promise<SafeUser | null> {
  const session = await getServerSession();
  if (!session) {
    return null;
  }

  await ensureSqlitePragmas();

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      name: true,
      username: true,
      role: true,
      divisionId: true,
      divisiAkses: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
      division: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  });

  if (!user || !user.isActive) {
    return null;
  }

  if (!(USER_ROLES as readonly string[]).includes(user.role)) {
    return null;
  }

  return {
    ...user,
    role: user.role as UserRole,
  };
}

