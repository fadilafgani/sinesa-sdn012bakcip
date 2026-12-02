# USER IMPORT SECURITY REVIEW — SINESA

**Tanggal Audit:** 2026-12-02  
**Cakupan:** `public/api/admin/users_import.php`, `public/api/utils/excel_helper.php`, `public/api/utils/user_schema.php`, `src/features/admin/components/user-import-modal.tsx`, `src/features/admin/services/admin.service.ts`

---

## 1. Checklist Pengendalian Keamanan (Terverifikasi)

| Area Keamanan | Kontrol yang Diimplementasikan | Bukti Verifikasi | Status |
|---|---|---|---|
| **Autentikasi & RBAC** | `require_role('admin')` dieksekusi sebelum percabangan aksi/metode pada `users_import.php`. | Unauthenticated → `401`; Guru → `403`; Siswa → `403` (`TC-02`). | **PASS** |
| **Otorisasi Sisi Server (Zero Client Trust)** | Saat `mode=import`, backend mem-parsing dan memvalidasi ulang seluruh file dari awal; tidak menerima array user dari client. | `parse_and_validate_uploaded_excel()` dipanggil pada `preview` dan `import`. | **PASS** |
| **Validasi Tipe & Magic Bytes File** | Memeriksa ekstensi (`.xlsx`, `.xls`) DAN magic bytes biner (`PK\x03\x04` untuk OOXML, `D0 CF 11 E0 A1 B1 1A E1` untuk OLE2 BIFF8) di frontend & backend. | File `.txt` & `.xlsx` palsu/corrupt ditolak HTTP `400` (`TC-14`, `TC-15`). | **PASS** |
| **Batas Ukuran & Anti-DoS (Zip Bomb / Row Cap)** | Batas ukuran file `5 MB`, batas entri ZIP `200`, batas total dekompresi XML `20 MB`, dan batas baris `1.000` baris per unggahan. | Diterapkan di `excel_helper.php` & `users_import.php`. | **PASS** |
| **Proteksi XXE (XML External Entity)** | Parsing XML `.xlsx` menggunakan `LIBXML_NONET \| LIBXML_NOCDATA` pada PHP 8.1 (external entity loader nonaktif secara default). | `read_xlsx_rows()` tidak pernah memuat entitas eksternal atau jaringan. | **PASS** |
| **Formula Injection (CSV/Excel Injection)** | `sanitize_excel_formula()` menambahkan tanda petik tunggal (`'`) pada sel yang diawali `=`, `+`, `-`, `@`, `\t`, atau `\r` saat ekspor laporan `.xlsx`. | `=HYPERLINK(...)` dan `+evil@sekolah.test` dinetralkan pada laporan (`TC-16`). | **PASS** |
| **Keamanan Password & Anti-Leakage** | Password di-hash dengan `PASSWORD_BCRYPT` (`cost: 10`), tidak pernah dimasukkan ke response JSON preview/import, DOM preview, `activity_logs`, maupun laporan `.xlsx`. | DB menyimpan `$2y$10$...`, `0` kebocoran di response/DOM/log (`TC-03`, `TC-05`, `TC-16`, `TC-19`). | **PASS** |
| **Sanitasi Input & Anti-Mass Assignment** | Seluruh input string disanitasi (`sanitize_string()`), role dipetakan lewat allowlist ketat (`admin`, `guru`/`teacher`, `siswa`/`student`), `nisn`/`nip` opsional dibatasi aman pada kapasitas kolom `VARCHAR(100)` (`mb_substr`), `kelas` jika diisi wajib cocok terhadap tabel `classes`, dan `INSERT` memakai kolom eksplisit dengan PDO prepared statements (`ATTR_EMULATE_PREPARES => false`). | Tidak ada dynamic column binding, SQL concatenation, maupun overflow kolom dari input Excel (`TC-20`–`TC-27`). | **PASS** |
| **Integritas Transaksi & Race Condition** | Batch insert 50 baris per transaksi (`beginTransaction`/`commit`/`rollBack`) dengan pengecekan ulang `SELECT id FROM profiles WHERE LOWER(email) = :email` tepat sebelum `INSERT`. | Mencegah akun duplikat dan data parsial inkonsisten (`TC-06`, `TC-07`). | **PASS** |
| **Dependency Supply-Chain Risk** | Tidak memasang paket npm `xlsx@0.18.5` yang memiliki CVE terbuka (Prototype Pollution & ReDoS). | `package.json` tidak berubah; nol dependensi baru. | **PASS** |

---

## 2. Evaluasi Risiko & Temuan Sisa (Residual Risks)

| ID | Temuan / Risiko | Tingkat Risiko | Alasan / Mitigasi Saat Ini | Rekomendasi Lanjutan |
|---|---|---|---|---|
| **SEC-IMP-01** | **Kebijakan Kompleksitas Password Minimum 6 Karakter** | Rendah (Low) | Disesuaikan dengan kebijakan autentikasi eksisting SINESA (`users.php` & `register.php` minimum 6 karakter) agar konsisten tanpa memecah alur login/registrasi yang berjalan. Template mencontohkan password kuat (`Siswa123!`, `Guru123!`, `Admin123!`). | Jika sekolah menaikkan kebijakan global ke minimal 8 karakter + kombinasi huruf/angka, ubah serentak di `register.php`, `users.php`, dan `users_import.php`. |
| **SEC-IMP-02** | **Rate Limiting Endpoint Import Massal** | Rendah (Low) | Endpoint hanya dapat diakses oleh Admin terautentikasi (`require_role('admin')`) dan dibatasi `5 MB` / `1.000` baris per permintaan. | Pertimbangkan pembatasan rate-limit per IP/Admin di reverse proxy (Nginx/Apache/Cloudflare) pada deployment publik berskala besar. |
| **SEC-IMP-03** | **Password Awal Bersifat Statis dari File Excel** | Informasional | Admin menentukan password awal di file Excel untuk distribusi akun sekolah; file Excel lokal di perangkat admin harus dihapus setelah import selesai. | Disarankan fitur opsional *force password change on first login* pada iterasi berikutnya. |

---

## 3. Keputusan Security Review

**STATUS: APPROVED FOR PRODUCTION USE** (tidak ditemukan kerentanan Critical, High, maupun Medium pada implementasi fitur Import Pengguna Excel).
