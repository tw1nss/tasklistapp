# Task List Per Divisi & Dashboard Leader/SPV (Next.js + Prisma SQLite + PM2)

Aplikasi manajemen tugas operasional per divisi berbasis RBAC dengan 2 role ketat (`LEADER_SPV` dan `STAFF`), berjalan langsung dengan Node.js + Prisma SQLite (WAL Mode) + PM2 (tanpa Docker).

## Cakupan Fase 1
- Proyek Next.js 15 (App Router + TypeScript + Tailwind CSS + Lucide Icons + Zod + `bcryptjs` + `jose`).
- Skema Prisma SQLite (`prisma/schema.prisma`) lengkap untuk 6 model (`Division`, `User`, `TaskTemplate`, `Task`, `TaskChecklist`, `TaskAuditLog`) menggunakan tipe `String` yang divalidasi ketat dengan Zod.
- Singleton `src/lib/prisma.ts` yang otomatis membuat folder `./data` dan mengaktifkan `PRAGMA journal_mode = WAL`, `PRAGMA busy_timeout = 5000`, serta `PRAGMA foreign_keys = ON` via `$queryRawUnsafe`.
- Seed awal (`prisma/seed.ts`): 1 divisi awal (`Operasional`) + 1 akun `LEADER_SPV` (`divisiAkses: "ALL"`).
- Autentikasi JWT HttpOnly cookie (`POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`) + halaman `/login` + `src/middleware.ts` pemisah 2 role.
- Halaman placeholder `/dashboard` dan `/my-tasks` untuk pengujian auth & logout.
- Konfigurasi produksi PM2 (`ecosystem.config.cjs`, mode `fork`, 1 instance).

---

## Menjalankan Secara Lokal (Development)

1. Salin `.env.example` menjadi `.env` dan sesuaikan isinya:
   ```bash
   cp .env.example .env
   ```
2. Install dependensi:
   ```bash
   npm install
   ```
3. Jalankan migrasi SQLite dan seed awal:
   ```bash
   npx prisma migrate dev --name init
   npx prisma db seed
   ```
4. Jalankan server development:
   ```bash
   npm run dev
   ```
5. Buka `http://localhost:3000` (otomatis diarahkan ke `/login`) lalu login menggunakan `SEED_ADMIN_USERNAME` & `SEED_ADMIN_PASSWORD` dari `.env`.

---

## Menjalankan di VPS Debian dengan PM2 (Tanpa Docker)

```bash
npm install
npx prisma generate
npx prisma migrate deploy
npx prisma db seed
npm run build
pm2 start ecosystem.config.cjs
pm2 save
```
*(Arahkan Nginx / Caddy / Cloudflare Tunnel ke `http://127.0.0.1:3000`.)*
