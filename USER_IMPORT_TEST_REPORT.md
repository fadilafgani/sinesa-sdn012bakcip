# USER IMPORT TEST REPORT — SINESA

**Tanggal Pengujian:** 2026-12-02 (Revisi Validasi NIP, NISN, & Kelas)  
**Lingkungan Uji:** Windows + Laragon (MySQL 8.0.30 `sinesa_db`, Apache 2.4 + PHP 8.1.10, Vite 8 + React 19, Headless Chrome CDP)  
**Hasil Akhir:** **28/28 PASS (100%)** | TypeScript & Vite Build: **PASS (`3.95s`)** | ESLint (modul baru): **0 Errors, 0 Warnings** | PHP Syntax: **PASS**

---

## 1. Ringkasan Eksekusi Build & Static Check

| Pemeriksaan | Perintah | Hasil | Catatan |
|---|---|---|---|
| PHP Syntax Check | `php -l` pada 6 file PHP backend | **PASS** | 0 syntax error |
| TypeScript & Production Build | `npm run build` (`tsc -b && vite build`) | **PASS** | 3060 modul, selesai dalam `4.83s`, 0 error |
| ESLint Modul Baru | `npx eslint src/features/admin/components/user-import-modal.tsx src/features/admin/services/admin.service.ts` | **PASS** | Exit code 0 (0 error, 0 warning) |

---

## 2. Matriks Pengujian Acceptance Criteria & Regresi

Seluruh pengujian dijalankan secara live terhadap MySQL, PHP API, dan browser Chrome (CDP) dengan data uji terisolasi (dibersihkan otomatis setelah pengujian selesai).

| ID | Skenario Acceptance Criteria | Metode Uji | Status | Bukti Aktual |
|---|---|---|---|---|
| **TC-01** | Download Template Excel (`.xlsx`) & petunjuk terbaru | API + Inspect Zip/XML | **PASS** | HTTP `200`, `3.679 bytes`, magic bytes `PK\x03\x04`, 2 sheet (`Data Pengguna`, `Petunjuk Pengisian`), 7 header tanpa `username`, petunjuk `kelas = Opsional untuk semua role`. |
| **TC-02** | Import oleh pengguna tanpa hak akses (RBAC) | API Probe (Unauth, Guru, Siswa) | **PASS** | Unauthenticated → HTTP `401`; Guru (`GET` template & `POST` import) → HTTP `403`; Siswa (`GET` template) → HTTP `403`. |
| **TC-03a** | Preview validasi 1 Admin, 1 Guru, 3 Siswa | API `mode=preview` + DB Check | **PASS** | HTTP `200`, `valid_count=5`, `db_before=0` (tidak menyimpan saat upload), tidak ada plaintext password di response body. |
| **TC-03b** | Konfirmasi import 1 Admin, 1 Guru, 3 Siswa | API `mode=import` + DB Check | **PASS** | HTTP `201`, `success_count=5`, `db_after=5`, tidak ada plaintext password di response body. |
| **TC-04** | Login email & password hasil import + verifikasi role & kelas | API `/api/auth/login` + `/api/auth/me` | **PASS** | Login Admin (`role=admin`), Guru (`role=teacher`), Siswa (`role=student`, `class_name=5A`) seluruhnya HTTP `200`; `/api/auth/me` mengembalikan `class_name=5A`. |
| **TC-05** | Verifikasi password tersimpan sebagai hash & log bersih | SQL Query `profiles` & `activity_logs` | **PASS** | Seluruh `password_hash` diawali `$2y$10$` (bcrypt cost 10); `0` kemunculan plaintext password pada `activity_logs`. |
| **TC-06** | Import 100 pengguna sekaligus (batch processing) | API `mode=import` + DB + Sample Login | **PASS** | `100/100` berhasil tersimpan dalam `12.030 ms` (2 batch transaksi @50 baris), `COUNT(*)=100`, login sampel baris ke-55 HTTP `200`. |
| **TC-07** | Import dengan email duplikat (DB & dalam file) | API `mode=preview` | **PASS** | Baris 2 (sudah di DB) → `duplicate` (*"Email sudah terdaftar di database."*), Baris 4 (duplikat dalam file) → `duplicate` (*"Email duplikat dengan baris 3 dalam file."*). |
| **TC-08** | Import dengan format email tidak valid | API `mode=preview` | **PASS** | Baris 5 (`bukan-email-valid`) → `invalid`, `error_fields=['email']`, *"Format email tidak valid."* |
| **TC-09** | Import dengan password kosong | API `mode=preview` | **PASS** | Baris 6 (password kosong) → `invalid`, `error_fields=['password']`, *"Password wajib diisi."* |
| **TC-10** | Import dengan role tidak dikenal | API `mode=preview` | **PASS** | Baris 7 (`kepsek`) → `invalid`, `error_fields=['role']`, *"Role 'kepsek' tidak dikenal. Gunakan: admin, guru, atau siswa."* |
| **TC-11** | Revisi: Import siswa tanpa kelas diperbolehkan | API `mode=preview` | **PASS** | Baris 8 (`role=siswa`, `kelas=''`) → `status=valid`, `kelas=""` (tidak mewajibkan kelas). |
| **TC-12** | Import dengan kelas tidak terdaftar (`99Z`) tetap ditolak | API `mode=preview` | **PASS** | Baris 9 (`kelas='99Z'`) → `invalid`, `error_fields=['kelas']`, *"Kelas '99Z' tidak terdaftar dalam database."* |
| **TC-20** | Revisi: Import Guru tanpa NIP | API `preview` + `import` + DB | **PASS** | HTTP `201`, tersimpan `role=teacher`, `nip=NULL`. |
| **TC-21** | Revisi: Import Guru dengan NIP < 18 digit (`12345`) | API `import` + DB | **PASS** | HTTP `201`, tersimpan `nip='12345'`. |
| **TC-22** | Revisi: Import Guru dengan NIP > 18 digit (24 digit) | API `import` + DB | **PASS** | HTTP `201`, tersimpan utuh `nip='198701012010011001999888'`. |
| **TC-23** | Revisi: Import Siswa tanpa NISN (dengan kelas valid `5A`) | API `import` + DB | **PASS** | HTTP `201`, tersimpan `nisn=NULL`, `class_name='5A'`. |
| **TC-24** | Revisi: Import Siswa dengan NISN < 10 digit (`4321`) | API `import` + DB | **PASS** | HTTP `201`, tersimpan `nisn='4321'`, `class_name='5B'`. |
| **TC-25** | Revisi: Import Siswa dengan NISN > 10 digit (16 digit) | API `import` + DB | **PASS** | HTTP `201`, tersimpan utuh `nisn='0123456789123456'`, `class_name='6A'`. |
| **TC-26** | Revisi: Import Siswa tanpa kelas tanpa auto-default | API `import` + DB | **PASS** | HTTP `201`, tersimpan `class_id=NULL`, `class_name=NULL` (tanpa relasi kelas default). |
| **TC-27** | Revisi: Import Admin minimal + Login email siswa tanpa kelas & guru NIP panjang | API `import` + `/api/auth/login` | **PASS** | Admin tanpa NIP/NISN/kelas tersimpan; login siswa tanpa kelas HTTP `200` (`class_name=null`); login guru NIP 24 digit HTTP `200`; login admin minimal HTTP `200`. |
| **TC-13** | Import dengan header tidak sesuai template | API `mode=preview` | **PASS** | HTTP `400`, pesan menyebut kolom hilang (`nama, kelas, nisn, nip`) dan kolom tak dikenal (`username`). |
| **TC-14** | Import file rusak (corrupt binary `.xlsx`) | API `mode=preview` | **PASS** | HTTP `400`, *"File rusak atau bukan dokumen Excel (.xlsx / .xls) yang valid."* |
| **TC-15** | Import format file tidak didukung (`.txt`) | API `mode=preview` | **PASS** | HTTP `400`, *"Format file tidak didukung. Hanya file Excel (.xlsx atau .xls) yang diperbolehkan."* |
| **TC-16** | Formula injection pada laporan Excel + bebas kolom password | API `export-report` + XML Decode | **PASS** | HTTP `200` (`2.517 bytes`), `=HYPERLINK(...)` → `'=HYPERLINK(...)`, `+evil@sekolah.test` → `'+evil@sekolah.test`, tidak ada header `password`. |
| **TC-17** | Dukungan format legacy Excel `.xls` (BIFF8 OLE2) | API `mode=preview` dengan real BIFF8 `.xls` | **PASS** | HTTP `200`, `valid_count=1`, seluruh kolom terbaca persis. |
| **TC-18** | Regresi: Fitur tambah pengguna manual (`POST /api/admin/users`) | API Create + Login | **PASS** | Create HTTP `201`, login akun manual HTTP `200`. |
| **TC-19** | E2E UI Browser (Upload → Preview → Konfirmasi → Hasil → Reload) | Chrome CDP Headless | **PASS** | Preview menampilkan ringkasan (`Total 3, Valid 1, Tidak Valid 1, Duplikat 1`), `passwordLeakedInDom=false`, konfirmasi SweetAlert sukses, hasil (`Berhasil 1, Gagal 1, Dilewati 1`), data & badge `Kelas 5A` tetap tampil setelah `F5` reload. |

---

## 3. Bukti Visual E2E (Chrome CDP)

1. **Step 1 — Modal Upload & Download Template:** Menampilkan tombol `Download Template (.xlsx)` dan area drag-and-drop dengan informasi batasan `5 MB` & `1.000 baris`.
2. **Step 2 — Preview & Validasi:** Menampilkan 5 kartu ringkasan, filter status, daftar kelas terdaftar, tabel preview per baris dengan badge status (`Valid`, `Duplikat`, `Tidak Valid`) & kolom bermasalah tanpa kolom password.
3. **Step 3 — Ringkasan Hasil Import:** Menampilkan total baris, berhasil, gagal, dilewati duplikat, tabel rincian data gagal/dilewati, serta tombol `Download Laporan Hasil Import (.xlsx)`.

---

## 4. Kesimpulan Pengujian

Seluruh 28 skenario uji (20 skenario awal + 8 skenario tambahan yang mencakup 12 poin revisi NIP, NISN, dan kelas opsional) dinyatakan **PASS (28/28)** tanpa regresi pada fitur manajemen pengguna manual, autentikasi email, maupun RBAC.
