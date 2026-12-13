# TRD: Aplikasi Task List Per Divisi (Next.js + Prisma SQLite + PM2)

## 1. Tech Stack Terkunci (Tanpa Docker)
- **Framework:** Next.js 15 (App Router) + TypeScript
- **Styling & UI:** Tailwind CSS + Lucide Icons
- **Database & ORM:** SQLite (WAL Mode) + Prisma ORM
- **Validasi Input:** Zod (wajib dipakai untuk validasi payload API & pengganti enum SQLite)
- **Autentikasi:** Custom Auth menggunakan `bcryptjs` (hash password) + `jose` (JWT di `HttpOnly`, `SameSite=Lax` cookie)
- **File Storage:** Disk lokal di luar `public/` (`./data/uploads/proofs`), disajikan khusus lewat API Route terproteksi (`/api/proofs/[...path]`)
- **Export Rekap:** Export CSV melalui endpoint terproteksi (`Content-Type: text/csv`)
- **Process Manager (Produksi):** PM2 (1 instance mode `fork`, DILARANG mode `cluster` untuk SQLite)
- **Catatan Penting:** JANGAN membuat `Dockerfile` atau `docker-compose.yml`. Proyek dijalankan langsung dengan Node.js (`npm run dev` lokal, `pm2` di VPS Ubuntu/Debian).

## 2. Arsitektur Keamanan & Autentikasi (2 Role Ketat)
- Hanya 2 role yang valid: `LEADER_SPV` dan `STAFF`.
- Login menggunakan `username` + `password` (tanpa email eksternal).
- Sesi disimpan dalam JWT cookie `HttpOnly`, `SameSite=Lax`, dan `Secure` aktif otomatis saat request lewat HTTPS (`x-forwarded-proto === "https"` atau `NEXT_PUBLIC_APP_URL` memakai `https://`), tetap bisa dites di `http://localhost:3000`.
- `middleware.ts` memvalidasi JWT di setiap request dan mengatur rute:
  - `/login` -> redirect otomatis sesuai role jika sudah login.
  - `/dashboard/*` -> khusus `LEADER_SPV` (jika `STAFF`, redirect ke `/my-tasks`).
  - `/my-tasks/*` -> dapat diakses `STAFF` dan `LEADER_SPV`.
- Sediakan skrip `prisma/seed.ts` untuk membuat divisi awal dan 1 akun `LEADER_SPV` (`divisiAkses = "ALL"`) berdasarkan `SEED_ADMIN_USERNAME` & `SEED_ADMIN_PASSWORD` di `.env`.

## 3. Konfigurasi Database & Stabilitas SQLite (WAJIB)
- Lokasi file database di luar folder `public/`: set `DATABASE_URL="file:../data/task.db"` di `.env` (Prisma membaca path relatif dari folder `prisma/`, sehingga file tersimpan di `<root>/data/task.db`).
- Pada singleton `src/lib/prisma.ts`, pastikan folder `./data` dibuat otomatis bila belum ada, lalu aktifkan pragma SQLite menggunakan `$queryRawUnsafe` (bukan `$executeRawUnsafe` karena pragma WAL mengembalikan baris hasil):
  - `PRAGMA journal_mode = WAL;`
  - `PRAGMA busy_timeout = 5000;`
  - `PRAGMA foreign_keys = ON;`
- **Kompatibilitas Prisma SQLite:** Karena connector SQLite di Prisma tidak mendukung blok `enum` native, gunakan tipe `String` di `prisma/schema.prisma` untuk seluruh field status/role/prioritas/aksi dan simpan data JSON sebagai `String` (JSON serialized), lalu validasi ketat menggunakan **Zod** + TypeScript union types di sisi backend.

## 4. Skema Database (`prisma/schema.prisma` — Provider `sqlite`)
Gunakan 6 model dengan relasi foreign key dan `id String @id @default(uuid())`:

1. `Division`:
   - `id`, `name` (String unique), `createdAt`, `updatedAt`, `updatedBy` (String nullable)
2. `User`:
   - `id`, `name`, `username` (String unique), `passwordHash`, `role` (String: `"LEADER_SPV" | "STAFF"`), `divisionId` (FK -> Division), `divisiAkses` (String nullable: `"ALL"` atau `divisionId` khusus `LEADER_SPV`), `isActive` (Boolean default true), `createdAt`, `updatedAt`, `updatedBy`
3. `TaskTemplate` (Tugas Rutin / Recurring):
   - `id`, `title`, `description` (String nullable), `divisionId` (FK -> Division), `defaultPriority` (String: `"LOW" | "MEDIUM" | "HIGH"`), `scheduleType` (String: `"DAILY" | "SHIFT_1" | "SHIFT_2" | "WEEKLY"`), `checklistItems` (String default `"[]"` — JSON array string), `isActive` (Boolean default true), `createdBy`, `updatedBy`, `updatedAt`
4. `Task`:
   - `id`, `templateId` (FK -> TaskTemplate nullable), `title`, `description` (String nullable), `divisionId` (FK -> Division), `assignedTo` (FK -> User), `priority` (String: `"LOW" | "MEDIUM" | "HIGH"`), `status` (String: `"PENDING" | "IN_PROGRESS" | "BLOCKED" | "WAITING_REVIEW" | "REVISION" | "APPROVED"`), `dueAt` (DateTime), `proofPhotoPath` (String nullable), `staffNotes` (String nullable), `revisionNotes` (String nullable), `completedAt` (DateTime nullable), `approvedAt` (DateTime nullable), `approvedBy` (FK -> User nullable), `createdBy`, `updatedBy`, `createdAt`, `updatedAt`
5. `TaskChecklist`:
   - `id`, `taskId` (FK -> Task, onDelete: Cascade), `label`, `isChecked` (Boolean default false)
6. `TaskAuditLog`:
   - `id`, `taskId` (FK -> Task, onDelete: Cascade), `action` (String: `"CREATED" | "EDITED" | "STATUS_CHANGED" | "HANDOVER" | "APPROVED" | "REVISED" | "DELETED"`), `actorId` (FK -> User), `oldValue` (String nullable — JSON string), `newValue` (String nullable — JSON string), `notes` (String nullable), `createdAt` (DateTime default now)

## 5. Penanganan Upload Foto Bukti Kerja (Privat & Mobile-First)
- Input file di halaman Staff wajib memakai `accept="image/*" capture="environment"` untuk memicu kamera belakang HP.
- Wajib kompresi gambar di browser menggunakan Canvas API sebelum upload: sisi terpanjang maksimal `1280px`, format `image/webp` atau `image/jpeg` kualitas `0.7` (target ukuran di bawah 250KB).
- Backend memastikan direktori ada (`fs.mkdir(..., { recursive: true })`) lalu menyimpan ke `./data/uploads/proofs/{divisionId}/{YYYY-MM}/{taskId}_{timestamp}.webp` (WAJIB di luar `public/`).
- Validasi server: cek magic bytes / MIME type gambar (`image/webp`, `image/jpeg`, `image/png`), batas maksimal `2MB`, dan bersihkan path dengan `path.resolve` + cek prefix direktori dasar untuk mencegah path traversal (`../`).
- Endpoint `GET /api/proofs/[...path]` wajib memverifikasi sesi login dan memastikan `STAFF` hanya bisa melihat foto dari tugas miliknya atau divisinya, sedangkan `LEADER_SPV` sesuai `divisiAkses`.

## 6. Aturan Validasi Backend (WAJIB)
1. Setiap endpoint tulis untuk CRUD user, CRUD divisi, edit/hapus tugas, dan approve/revisi wajib memverifikasi `session.role === "LEADER_SPV"` di sisi server.
2. Pembatasan divisi: jika `LEADER_SPV` memiliki `divisiAkses !== "ALL"`, tolak mutasi atau baca data lintas divisi dengan HTTP `403 Forbidden`.
3. Penguncian tugas selesai: tolak semua perubahan dari `STAFF` jika `task.status === "APPROVED"` atau `task.assignedTo !== session.userId`.
4. Validasi bukti kerja: tolak perubahan status ke `WAITING_REVIEW` jika `proofPhotoPath` kosong atau ada item `TaskChecklist` yang masih `isChecked = false`.
5. Audit log otomatis: gunakan `prisma.$transaction` agar setiap mutasi penting sekaligus menulis baris baru di `TaskAuditLog`.
6. Generator tugas rutin: tombol/endpoint "Generate Tugas Rutin Hari Ini" wajib idempoten (cek kombinasi `templateId` + rentang tanggal hari ini agar tidak membuat duplikat).
7. Keamanan dasar tambahan: semua query wajib lewat Prisma ORM (hindari raw SQL dengan input user), jangan pernah mengirim `passwordHash` dalam response API mana pun.

## 7. File Konfigurasi Pendukung
- `.env.example`: berisi `DATABASE_URL`, `JWT_SECRET`, `NEXT_PUBLIC_APP_URL`, `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD`.
- `.gitignore`: wajib memasukkan `data/`, `.env`, dan `node_modules/`.
- `ecosystem.config.cjs`: konfigurasi PM2 siap pakai (`exec_mode: "fork"`, `instances: 1`, `NODE_ENV: "production"`, port `3000`).