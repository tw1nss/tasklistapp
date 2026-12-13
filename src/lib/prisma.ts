import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  sqlitePragmasPromise?: Promise<void>;
};

function ensureDataDirectory(): void {
  const dataDir = path.resolve(process.cwd(), "data");
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
}

async function applySqlitePragmas(client: PrismaClient): Promise<void> {
  // PRAGMA journal_mode = WAL mengembalikan baris hasil, sehingga wajib memakai $queryRawUnsafe
  await client.$queryRawUnsafe("PRAGMA journal_mode = WAL;");
  await client.$queryRawUnsafe("PRAGMA busy_timeout = 5000;");
  await client.$queryRawUnsafe("PRAGMA foreign_keys = ON;");
}

function createPrismaClient(): PrismaClient {
  ensureDataDirectory();

  return new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
}

export const prisma: PrismaClient =
  globalForPrisma.prisma ?? createPrismaClient();

globalForPrisma.prisma = prisma;

if (!globalForPrisma.sqlitePragmasPromise) {
  globalForPrisma.sqlitePragmasPromise = applySqlitePragmas(prisma).catch(
    (err) => {
      globalForPrisma.sqlitePragmasPromise = undefined;
      console.error("[Prisma] Gagal mengaktifkan SQLite PRAGMA:", err);
    }
  );
}

export async function ensureSqlitePragmas(): Promise<void> {
  if (!globalForPrisma.sqlitePragmasPromise) {
    globalForPrisma.sqlitePragmasPromise = applySqlitePragmas(prisma).catch(
      (err) => {
        globalForPrisma.sqlitePragmasPromise = undefined;
        throw err;
      }
    );
  }
  await globalForPrisma.sqlitePragmasPromise;
}

export default prisma;

