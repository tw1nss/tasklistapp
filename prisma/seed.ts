import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const dataDir = path.resolve(process.cwd(), "data");
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  // Aktifkan WAL & foreign keys pada saat seeding
  await prisma.$queryRawUnsafe("PRAGMA journal_mode = WAL;");
  await prisma.$queryRawUnsafe("PRAGMA busy_timeout = 5000;");
  await prisma.$queryRawUnsafe("PRAGMA foreign_keys = ON;");

  const adminUsername = (process.env.SEED_ADMIN_USERNAME || "").trim();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || "";
  const adminName = (process.env.SEED_ADMIN_NAME || "Leader Operasional").trim();

  if (!adminUsername || !adminPassword) {
    throw new Error(
      "SEED_ADMIN_USERNAME dan SEED_ADMIN_PASSWORD wajib diisi di file .env sebelum menjalankan seed."
    );
  }

  if (adminPassword.length < 8) {
    throw new Error(
      "SEED_ADMIN_PASSWORD minimal harus 8 karakter demi keamanan."
    );
  }

  // 1. Buat divisi awal "Operasional"
  const division = await prisma.division.upsert({
    where: { name: "Operasional" },
    update: {},
    create: {
      name: "Operasional",
      updatedBy: "SYSTEM_SEED",
    },
  });

  // 2. Buat akun LEADER_SPV awal dengan divisiAkses = "ALL"
  const passwordHash = await bcrypt.hash(adminPassword, 12);

  const adminUser = await prisma.user.upsert({
    where: { username: adminUsername },
    update: {
      name: adminName,
      passwordHash,
      role: "LEADER_SPV",
      divisionId: division.id,
      divisiAkses: "ALL",
      isActive: true,
      updatedBy: "SYSTEM_SEED",
    },
    create: {
      name: adminName,
      username: adminUsername,
      passwordHash,
      role: "LEADER_SPV",
      divisionId: division.id,
      divisiAkses: "ALL",
      isActive: true,
      updatedBy: "SYSTEM_SEED",
    },
    select: {
      id: true,
      name: true,
      username: true,
      role: true,
      divisiAkses: true,
      division: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  });

  console.log("Seed berhasil dijalankan:");
  console.log(`- Divisi : ${division.name} (${division.id})`);
  console.log(
    `- Admin  : ${adminUser.username} | Role: ${adminUser.role} | Akses: ${adminUser.divisiAkses}`
  );
}

main()
  .catch((error) => {
    console.error("Gagal menjalankan seed:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

