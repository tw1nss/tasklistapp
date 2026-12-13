# AI Coding Guidelines (Vibe Coding Rules)

## Prinsip Kerja
1. Selalu baca `PRD.md` dan `TRD.md` sebelum menulis atau mengubah kode.
2. Kerjakan pengembangan secara bertahap per fase. Tunggu konfirmasi sebelum lanjut ke fase berikutnya:
   - Fase 1: Setup proyek Next.js + Prisma SQLite (WAL) + Autentikasi & Middleware 2 Role (`LEADER_SPV` & `STAFF`).
   - Fase 2: CRUD Divisi, User, Tugas Ad-Hoc, dan Template Tugas Rutin (sisi `LEADER_SPV`).
   - Fase 3: Tampilan Mobile Staff (lihat tugas, update status, upload foto kamera terkompresi, blocker, handover).
   - Fase 4: Dashboard Analitik SPV (KPI live, review approve/revisi, workload, audit log, rekap & export CSV).
3. DILARANG menghapus fungsi, state, atau fitur yang sudah berjalan saat melakukan perbaikan bug atau naik fase, kecuali diminta secara eksplisit.
4. Gunakan UI yang bersih, kontras jelas, dan tombol ramah sentuhan jari (minimal tinggi 44px) pada tampilan Staff mobile.
5. Selalu tangani error dengan pesan yang jelas (toast/alert), hindari layar putih kosong (blank screen) saat data kosong atau gagal fetch.
6. Saat menampilkan daftar atau tabel, pastikan ada empty state yang informatif dan loading indicator.