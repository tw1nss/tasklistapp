# PRD: Aplikasi Task List Per Divisi & Dashboard Leader/SPV

## 1. Ringkasan Proyek
Aplikasi web manajemen tugas operasional per divisi berbasis RBAC (Role-Based Access Control) yang memisahkan layar eksekusi lapangan yang ringan (mobile-first) untuk Staff dengan dashboard kontrol, penugasan, dan rekap analitik (desktop-friendly) untuk Leader/SPV.

## 2. Pembagian Role & Hak Akses (Ketat: Hanya 2 Role)
Sistem HANYA memiliki 2 role: `LEADER_SPV` dan `STAFF`.

### A. Role: `LEADER_SPV` (Kontrol Penuh - Admin + Operasional)
- Satu-satunya role yang berhak menambah, mengubah, dan menghapus data.
- Memiliki atribut `divisi_akses`:
  - Jika `ALL`: dapat mengelola dan melihat seluruh divisi.
  - Jika berisi `division_id` tertentu: hanya dapat mengelola user, tugas, dan rekap pada divisinya sendiri.
- Hak akses utama:
  - CRUD akun user (tambah, edit, nonaktifkan, reset password).
  - CRUD daftar divisi (khusus `divisi_akses === "ALL"`).
  - CRUD tugas (rutin/recurring maupun dadakan/ad-hoc).
  - Assign & reassign PIC, ubah prioritas (Low/Medium/High), dan ubah deadline.
  - Review hasil kerja Staff: ubah status menjadi `APPROVED` atau kembalikan ke `REVISION` dengan catatan.
  - Mengakses dashboard live, workload per staff, audit log, dan export rekap (CSV).

### B. Role: `STAFF` (Eksekusi Saja)
- TIDAK memiliki akses edit/hapus user, divisi, maupun detail tugas (judul, deadline, PIC).
- Hak akses terbatas pada tugas yang di-assign ke dirinya atau divisinya:
  - Melihat daftar tugas aktif dan riwayat tugas miliknya.
  - Mengubah status progres: `PENDING` -> `IN_PROGRESS` -> `WAITING_REVIEW`.
  - Menandai tugas sebagai `BLOCKED` (wajib isi catatan kendala).
  - Mengunggah bukti kerja (foto langsung dari kamera HP + catatan + centang semua sub-checklist).
  - Melakukan oper tugas (handover) antar shift ke rekan satu divisi dengan catatan serah terima.
- TIDAK dapat mengubah tugas yang statusnya sudah `APPROVED`.

## 3. Siklus Status Tugas (Task Lifecycle)
1. `PENDING`: Tugas baru dibuat oleh Leader/SPV, belum dikerjakan.
2. `IN_PROGRESS`: Sedang dikerjakan oleh Staff.
3. `BLOCKED`: Terhambat kendala lapangan (muncul highlight di dashboard SPV).
4. `WAITING_REVIEW`: Staff sudah selesai dan melampirkan bukti kerja, menunggu pengecekan SPV.
5. `REVISION`: Ditolak SPV, dikembalikan ke Staff beserta catatan perbaikan.
6. `APPROVED`: Diterima SPV dan terkunci permanen bagi Staff (masuk hitungan rekap selesai).
7. Flag otomatis `OVERDUE`: Aktif secara dinamis jika waktu sekarang melewati `due_at` dan status belum `APPROVED`.

## 4. Fitur Utama per Halaman
### Halaman Login
- Login menggunakan username dan password.
- Setelah login, redirect otomatis sesuai role:
  - `LEADER_SPV` -> `/dashboard`
  - `STAFF` -> `/my-tasks`

### Tampilan Staff (Mobile-First)
- Filter cepat: Hari Ini, Sedang Dikerjakan, Perlu Revisi, Selesai.
- Kartu tugas menampilkan: Judul, Prioritas (badge warna), Deadline (countdown / badge OVERDUE), Status, dan catatan revisi SPV bila status `REVISION`.
- Form Penyelesaian Tugas:
  - Sub-checklist wajib centang semua (jika ada).
  - Input foto bukti kerja (wajib mendukung `capture="environment"` untuk buka kamera belakang HP langsung).
  - Catatan hasil pengerjaan atau kendala.
- Tombol Handover Shift (memilih rekan satu divisi aktif + catatan serah terima).

### Dashboard Leader / SPV (Desktop-Friendly, Tetap Responsif)
- KPI Cards (Live): Total Tugas Hari Ini, Pending, In Progress, Blocked, Waiting Review, Overdue, Approved.
- Tab Antrean Review: Daftar tugas berstatus `WAITING_REVIEW` lengkap dengan preview foto bukti dan tombol cepat **Approve** / **Revisi**.
- Panel Workload Tim: Menampilkan jumlah tugas aktif per Staff agar pembagian kerja merata.
- Manajemen Tugas: Buat tugas Ad-Hoc dan template Tugas Rutin (Harian / Per Shift / Mingguan) + tombol Generate Tugas Rutin Hari Ini.
- Riwayat Audit Log: Modal/drawer histori perubahan, handover, dan revisi pada tiap tugas.
- Halaman Rekap & Export: Filter berdasarkan rentang tanggal, divisi, dan nama Staff. Menampilkan total tugas, jumlah selesai, persentase selesai, on-time rate, dan tombol Export CSV.
- Manajemen User & Divisi: Form CRUD akun dan pembagian divisi.