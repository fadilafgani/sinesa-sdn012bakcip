# USER IMPORT IMPLEMENTATION REPORT — SINESA

**Tanggal:** 2026-12-02 (Revisi Validasi NIP, NISN, & Kelas)  
**Fitur:** Import Pengguna Massal Menggunakan Excel (`.xlsx` / `.xls`)  
**Status:** Selesai & Terverifikasi (`28/28 PASS`, `tsc -b && vite build` PASS, ESLint `0 errors` pada modul baru)

---

## 1. Ringkasan Audit Kondisi Proyek (Pra-Implementasi)

Sebelum menulis kode, dilakukan audit menyeluruh terhadap arsitektur aktual SINESA:

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS 4, Zustand, SweetAlert2, Lucide Icons. Tidak terdapat pustaka Excel pihak ketiga di `package.json` (dan paket `xlsx` di npm memiliki CVE terbuka sehingga sengaja tidak ditambahkan).
- **Backend:** Pure PHP 8.1 REST API (`public/api/`) tanpa dependensi Composer, dengan ekstensi bawaan `ZipArchive`, `SimpleXML`, `xml`, `mbstring`, `PDO`, `pdo_mysql`.
- **Autentikasi & Password:**
  - Login (`public/api/auth/login.php`) menggunakan **email** (`LOWER(email)`) sebagai identitas utama autentikasi, memverifikasi sandi dengan `password_verify()`, dan menerbitkan JWT Access Token + HttpOnly Refresh Token Cookie.
  - Hashing password pada `public/api/admin/users.php` dan `public/api/auth/register.php` menggunakan `password_hash($password, PASSWORD_BCRYPT, ['cost' => 10])`.
  - Mekanisme login dan autentikasi eksisting **tidak diubah**.
- **RBAC:** Endpoint admin dilindungi `require_role('admin')` (`public/api/middleware/auth.php`).
- **Struktur Database Aktual (`sinesa_db`):**
  - Tabel `profiles` awalnya belum memiliki kolom `class_id`, `class_name`, `nisn`, `nip`, dan belum tersedia tabel referensi `classes`.
  - Mengikuti pola migrasi non-destruktif & idempoten SINESA (serupa `quizzes/index.php` dan `database/migrations/2026_11_13_*.sql`), ditambahkan migrasi SQL idempoten sekaligus runtime schema guard PHP agar kompatibel penuh tanpa downtime.

---

## 2. Arsitektur Implementasi

```text
[Admin Browser: AdminDashboard -> UserImportModal]
   │  1. Pre-validasi frontend (ekstensi .xlsx/.xls, ukuran <= 5MB, magic bytes)
   │  2. GET  /api/admin/users-import?action=template        -> Unduh template .xlsx (2 sheet)
   │  3. POST /api/admin/users-import (mode=preview, file)   -> Validasi ulang & preview JSON (tanpa password, 0 write DB)
   │  4. POST /api/admin/users-import?action=export-report   -> Unduh Laporan Validasi .xlsx
   │  5. POST /api/admin/users-import (mode=import, file)    -> Re-validasi penuh + batch insert transaksi (50 baris/batch)
   │  6. POST /api/admin/users-import?action=export-report   -> Unduh Laporan Hasil Import .xlsx
   ▼
[PHP 8.1 Backend: public/api/admin/users_import.php]
   ├── Middleware: require_role('admin') (401 unauth, 403 non-admin)
   ├── Schema Guard: public/api/utils/user_schema.php (classes + profiles.class_id/class_name/nisn/nip)
   ├── Excel Engine: public/api/utils/excel_helper.php (pure-PHP .xlsx OOXML + .xls BIFF8 OLE2 + .xlsx writer)
   └── Database: MySQL sinesa_db (batched transactions + bcrypt cost 10 + activity_logs)
```

### Pertimbangan Architect, RTK, Ponytail, & Caveman
- **Zero Dependency Bloat & CVE Avoidance (Ponytail):** Menggunakan ekstensi PHP 8.1 bawaan (`ZipArchive` + `SimpleXML`) + parser BIFF8 ringan untuk `.xls`, sehingga `package.json` tetap bersih dan terhindar dari kerentanan Prototype Pollution / ReDoS pada `xlsx@0.18.5`.
- **Single Source of Truth (Architect):** Template Excel dihasilkan langsung dari backend sehingga daftar kelas terdaftar pada sheet `Petunjuk Pengisian` selalu sinkron dengan tabel `classes` di database.
- **No Premature Persistence (RTK):** Tahap unggah (`mode=preview`) strictly read-only. Saat konfirmasi (`mode=import`), backend memvalidasi ulang seluruh file dari awal (tidak memercayai payload preview client).
- **Batch Transaction Integrity:** Penyimpanan dilakukan per batch 50 baris dengan hashing bcrypt di luar lock transaksi dan pengecekan ulang duplikasi email tepat sebelum `INSERT`.

---

## 3. Daftar File yang Dibuat & Diubah

### File Baru
| File | Deskripsi |
|---|---|
| `database/migrations/2026_12_02_add_classes_and_profile_fields.sql` | Migrasi SQL non-destruktif & idempoten: tabel `classes` (seed kelas default `1A`–`6B`) + kolom `class_id`, `class_name`, `nisn`, `nip` pada `profiles`. |
| `public/api/utils/user_schema.php` | Runtime idempotent schema guard (`ensure_user_import_schema`) dan helper lookup kelas terdaftar (`get_registered_classes_map`). |
| `public/api/utils/excel_helper.php` | Reader `.xlsx` (ZipArchive + SimpleXML), reader `.xls` (BIFF8 OLE2), writer multi-sheet `.xlsx`, proteksi zip-bomb/XXE, dan netralisasi formula injection. |
| `public/api/admin/users_import.php` | Endpoint API lengkap untuk template, classes, preview validasi, eksekusi batch import, dan ekspor laporan `.xlsx`. |
| `src/features/admin/components/user-import-modal.tsx` | Modal UI 3-langkah (Upload/Drag-Drop → Preview & Validasi → Hasil Import) konsisten dengan tema SINESA. |

### File Dimodifikasi (Minimal & Non-Breaking)
| File | Perubahan |
|---|---|
| `public/.htaccess` | Menambahkan rewrite rule `^api/admin/users-import/?$` → `api/admin/users_import.php`. |
| `public/api/config/jwt.php` | Menambahkan field aditif `class_id`, `class_name`, `nisn`, `nip` pada `JWT::formatAuthPayload()` agar login & `/api/auth/me` mengembalikan kelas pengguna. |
| `public/api/admin/users.php` | Memanggil `ensure_user_import_schema($pdo)` dan menyertakan `class_id`, `class_name`, `nisn`, `nip` pada `format_profile_row()`. |
| `public/api/profile.php` | Menyertakan `class_id`, `class_name`, `nisn`, `nip` pada `format_profile_row()`. |
| `src/types/index.ts` | Menambahkan properti opsional `class_id`, `class_name`, `nisn`, `nip` pada interface `Profile`. |
| `src/features/admin/services/admin.service.ts` | Menambahkan method `downloadImportTemplate`, `previewUsersImport`, `executeUsersImport`, `downloadImportReport`. |
| `src/features/admin/pages/dashboard.tsx` | Menambahkan tombol **Import Excel**, badge kelas pada tabel pengguna, pencarian berdasarkan email/kelas, serta mounting `<UserImportModal />` tanpa mengubah fitur eksisting. |

---

## 4. Kontrak Endpoint API

Seluruh endpoint dilindungi `Authorization: Bearer <admin_jwt>` (`require_role('admin')`).

| Method & Path | Fungsi | Input | Output |
|---|---|---|---|
| `GET /api/admin/users-import?action=template` | Unduh template resmi | — | Binary `.xlsx` (`Data Pengguna` + `Petunjuk Pengisian`) |
| `GET /api/admin/users-import?action=classes` | Daftar kelas terdaftar | — | JSON `{ success: true, data: [{ id, name, grade_level }] }` |
| `POST /api/admin/users-import` | Preview validasi | `multipart/form-data`: `mode=preview`, `file` | JSON `{ summary, rows (tanpa password), registered_classes }` |
| `POST /api/admin/users-import` | Eksekusi import massal | `multipart/form-data`: `mode=import`, `file` | HTTP `201`, JSON `{ summary, imported_users (tanpa password), failed_rows, skipped_rows, report_rows }` |
| `POST /api/admin/users-import?action=export-report` | Ekspor laporan validasi / hasil import | JSON `{ report_type, summary, rows }` | Binary `.xlsx` (formula injection dinetralkan, tanpa kolom password) |

---

## 5. Format Template Excel & Aturan Validasi

### Struktur Kolom (`Sheet 1: Data Pengguna`)
| Kolom | Status | Aturan Validasi |
|---|---|---|
| `nama` | Wajib | 2 – 255 karakter setelah sanitasi. |
| `email` | Wajib | Format email valid (`FILTER_VALIDATE_EMAIL`), lowercase normalized, unik di file dan belum terdaftar di `profiles.email`. Identitas utama login (tanpa kolom `username`). |
| `password` | Wajib | Tidak kosong/spasi, 6 – 128 karakter (selaras kebijakan SINESA), disimpan sebagai bcrypt hash cost 10, tidak pernah dikembalikan di preview/response/log/laporan. |
| `role` | Wajib | Hanya menerima `admin`, `guru`, atau `siswa` (serta alias kanonis `teacher`, `student` → dipetakan ke enum DB `admin`, `teacher`, `student`). |
| `kelas` | Opsional untuk semua role | Boleh dikosongkan untuk semua role termasuk `siswa` (tersimpan `NULL` tanpa auto-default kelas). Apabila diisi, harus sesuai kelas yang terdaftar di tabel `classes` (case-insensitive, mis. `5a` → `5A`). |
| `nisn` | Opsional | Boleh dikosongkan. Tidak dibatasi jumlah digit atau format; jika diisi, disimpan apa adanya setelah sanitasi pada kolom `profiles.nisn` (`VARCHAR(100) NULL`). |
| `nip` | Opsional | Boleh dikosongkan. Tidak dibatasi jumlah digit atau format; jika diisi, disimpan apa adanya setelah sanitasi pada kolom `profiles.nip` (`VARCHAR(100) NULL`). |

### `Sheet 2: Petunjuk Pengisian`
Berisi penjelasan setiap kolom (`nama`, `email`, `password`, `role` = Wajib; `kelas` = Opsional untuk semua role; `nisn`, `nip` = Opsional), kebijakan password, daftar role yang diperbolehkan, serta daftar kelas terdaftar yang ditarik langsung dari database.

### Riwayat Revisi Validasi (2026-12-02)
- Menghapus kewajiban kolom `kelas` pada role `siswa`; jika kosong disimpan `class_id = NULL, class_name = NULL` tanpa penetapan kelas default otomatis, sedangkan jika diisi tetap divalidasi terhadap tabel `classes`.
- Menghapus pembatasan jumlah digit/format pada kolom `nisn` dan `nip` serta memperluas kapasitas kolom `profiles.nisn` dan `profiles.nip` menjadi `VARCHAR(100) NULL` secara idempoten (`2026_12_02_add_classes_and_profile_fields.sql` & `user_schema.php`) agar NIP > 18 digit maupun NISN > 10 digit tersimpan tanpa truncating error MySQL.
- Memperbarui teks petunjuk pada Sheet 2 template Excel dan modal `UserImportModal`.

---

## 6. Keterbatasan & Catatan Operasional

1. **Batas Per Unggahan:** Maksimal `5 MB` dan `1.000` baris per file untuk menjaga stabilitas waktu hashing bcrypt pada server PHP standar (`~12 detik` per 100 akun dengan bcrypt cost 10).
2. **Pengelolaan Master Kelas:** Tabel `classes` di-seed otomatis dengan `1A`–`6B` pada migrasi awal. Jika sekolah memerlukan UI CRUD khusus untuk menambah/mengedit daftar kelas baru selain melalui SQL/database, dapat ditambahkan pada iterasi berikutnya sebagai modul Manajemen Kelas terpisah.
