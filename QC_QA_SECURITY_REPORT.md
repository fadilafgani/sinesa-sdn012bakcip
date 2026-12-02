# QC/QA SECURITY REPORT — SINESA

**Tanggal Audit:** 2026-12-02  
**Ruang Lingkup:** Seluruh 34 file PHP di `public/api/`, konfigurasi CORS/JWT/Cookie, mekanisme upload media, penyimpanan token frontend (`src/core/api-client.ts`), serta pengujian langsung *black-box & grey-box* terhadap endpoint aktif (`scratch/qa_security_audit.cjs` & `scratch/qa_functional_engine_perf.cjs`).

---

## 1. Ringkasan Postur Keamanan

| Area Keamanan | Status Pra-Fix | Status Pasca-Fix | Ringkasan |
|---|---|---|---|
| **Authentication & JWT** | **CRITICAL FAIL** | **PASS** | Backdoor `'Password123!'`, fallback secret hardcoded, dan refresh-token confusion telah ditutup sepenuhnya. |
| **Authorization / RBAC** | **CRITICAL FAIL** | **PASS** | Seluruh endpoint Admin/Guru/Session/Participant/Upload kini memverifikasi role & token akses secara ketat. |
| **Data Isolation (IDOR)** | **HIGH FAIL** | **PASS** | Isolasi antar-guru (kuis, soal, opsi, terminasi sesi), profil murid, monitoring sesi, dan submit jawaban murid terdaftar telah ditegakkan. |
| **Score & Gameplay Integrity** | **CRITICAL FAIL** | **PASS** | Tampering skor/nyawa via `POST`/`PUT /api/participants` dan submit atas nama murid terdaftar tanpa token telah diblokir (`HTTP 401/403`). |
| **File Upload Security** | **CRITICAL FAIL** | **PASS** | `/api/upload.php` kini mewajibkan JWT, cek role, dan validasi MIME biner `finfo_file`; upload lokal tidak lagi bocor ke domain produksi. |
| **CORS & Cookie Hygiene** | **HIGH FAIL** | **PASS** | Arbitrary origin reflection dihentikan via allowlist; `sinesa_refresh_token` HttpOnly `SameSite=Lax`; 0 token di `localStorage`/`sessionStorage`. |
| **SQL Injection & XSS** | **HIGH (XSS)** | **PASS** | PDO native prepared statements (`ATTR_EMULATE_PREPARES => false`) menahan seluruh probe SQLi; XSS fallback `LatexRenderer` telah di-escape. |
| **Answer Key Confidentiality** | **MEDIUM RISK** | **ACCEPTED LIMITATION** | `GET /api/questions?type=options` masih menyertakan `is_correct` untuk kompatibilitas highlight client-side (`SEC-20`). |

---

## 2. Bukti Pengujian Keamanan (Sebelum vs Sesudah Perbaikan)

| Probe ID | Vektor Serangan yang Diuji | Hasil SEBELUM Fix | Hasil SESUDAH Fix | Severity |
|---|---|---|---|---|
| `SEC-ESC-01` | Murid mengirim cookie `sinesa_refresh_token` sebagai `Authorization: Bearer` ke `PUT /api/sessions` | **EXPLOITABLE** — `HTTP 200`, murid mengubah stage sesi Guru menjadi `leaderboard` | **BLOCKED** — `HTTP 401` (`type !== 'access'`) | Critical |
| `SEC-SUB-01` | Penyerang tanpa token memanggil `POST /api/answers/submit.php` memakai `participant_id` murid terdaftar | **EXPLOITABLE** — `HTTP 201`, jawaban palsu tersimpan | **BLOCKED** — `HTTP 401` | Critical |
| `SEC-13` | Peserta mengirim `{"score": 99999, "lives": 99}` pada `POST /api/participants` | **EXPLOITABLE** — `score=99999, lives=99` tersimpan di DB | **MITIGATED** — server memaksa `score=0, lives=session.lives_count` | Critical |
| `SEC-14` | Penyerang tanpa token memanggil `PUT /api/participants?id=...` `{score: 88888, lives: 50}` | **EXPLOITABLE** — `HTTP 200`, skor berubah jadi `88888` | **BLOCKED** — `HTTP 403` | Critical |
| `SEC-15` | Penyerang tanpa token memanggil `DELETE /api/participants?id=...` | **EXPLOITABLE** — `HTTP 200`, peserta terhapus | **BLOCKED** — `HTTP 401` | High |
| `SEC-16` | Upload file PHP polyglot (`<?php echo "PWN"; ?>`) dinamai `evil.jpg` ke `/api/upload.php` tanpa token | **EXPLOITABLE** — `HTTP 200, success=true` | **BLOCKED** — `HTTP 401` (dan `HTTP 415` oleh `finfo_file` jika terautentikasi) | Critical |
| `SEC-18` | Registrasi mandiri `role: "admin"` tanpa token | **BROKEN** — `HTTP 200` fatal PHP error (missing `auth.php`) | **BLOCKED** — `HTTP 403` JSON terstandar | Critical |
| `SEC-06` | Request dengan header `Origin: https://evil-attacker.example.com` | **EXPLOITABLE** — `ACAO: https://evil-attacker.example.com` + `ACAC: true` | **BLOCKED** — header `ACAO`/`ACAC` tidak dikirim | High |
| `SEC-10` | Guru 2 menyuntikkan opsi ke pertanyaan milik Guru 1 (`POST ?type=options`) | **EXPLOITABLE** — `HTTP 201` | **BLOCKED** — `HTTP 403` | High |
| `SEC-11` | Guru 2 membajak pertanyaan milik Guru 1 via `POST` upsert `id` | **EXPLOITABLE** — `HTTP 201` | **BLOCKED** — `HTTP 403` | High |
| `SEC-12` | Guru 2 menghentikan sesi live Guru 1 via `PUT ?action=terminate_by_ids` | **EXPLOITABLE** — `terminated=1`, sesi Guru 1 `completed` | **BLOCKED** — `terminated=0`, sesi Guru 1 tetap `active` | High |
| `SEC-08` | Murid membaca profil Admin via `GET /api/profile.php?id=<admin_id>` | **EXPLOITABLE** — `HTTP 200` (bocor email/role Admin) | **BLOCKED** — `HTTP 403` | Medium |
| `SEC-19` | Publik mengakses seluruh jawaban sesi via `GET /api/answers?session_id=` | **EXPLOITABLE** — `HTTP 200` | **BLOCKED** — `HTTP 401` | Medium |
| `SEC-07` | Penggunaan ulang token setelah `POST /api/auth/logout.php` | **PASS** — `HTTP 401` | **PASS** — `HTTP 401` | High |
| `SEC-17` | SQL Injection `' OR '1'='1' -- ` pada `/api/auth/login.php` | **PASS** — `HTTP 401` | **PASS** — `HTTP 401` | Critical |
| `UI-01` | Inspeksi `localStorage` & `sessionStorage` di Headless Chrome | **PASS** — 0 token tersimpan | **PASS** — 0 token tersimpan (strict in-memory JWT) | High |

---

## 3. Temuan Risiko Tersisa & Rekomendasi Hardening Lanjutan

1. **Answer Key Exposure pada Payload Opsi (`SEC-20`, Medium — Accepted for Current Release)**
   - **Risiko:** `GET /api/questions?question_id=...&type=options` mengembalikan `is_correct` & `match_text` kepada murid saat soal aktif.
   - **Rekomendasi:** Pada iterasi berikutnya, strip `is_correct` dan `match_text` saat `current_stage !== 'question_result'` (untuk non-guru/non-admin), dan kirim kunci jawaban secara eksplisit pada event SSE `StageChanged (question_result)` atau respons `POST /api/answers/submit.php`.
2. **Rate Limiting Endpoint Autentikasi & PIN (Medium)**
   - **Risiko:** Belum ada pembatasan percobaan gagal pada `/api/auth/login.php`, `/api/auth/register.php`, dan `GET /api/quizzes?pin=`.
   - **Rekomendasi:** Aktifkan rate limiting di Nginx/Apache/Cloudflare (mis. maks 10 req/menit per IP untuk `/api/auth/*`) atau tabel throttle berbasis IP+email.
3. **Token JWT pada Query String SSE (`realtime-channel.ts`, Medium/Low)**
   - **Risiko:** Native browser `EventSource` tidak mendukung custom header `Authorization`, sehingga `token` dikirim lewat query string `?token=...` yang dapat terekam di access log server.
   - **Rekomendasi:** Gunakan cookie `HttpOnly` berumur pendek khusus SSE atau matikan pencatatan query string `token` pada log Apache/Nginx.
4. **Sanitasi Error Database pada HTTP 500 (Medium)**
   - **Risiko:** 12 endpoint PHP masih menambahkan `$e->getMessage()` pada pesan JSON 500.
   - **Rekomendasi:** Hapus interpolasi `$e->getMessage()` dari respons klien ketika `APP_ENV=production` dan pertahankan hanya pada `error_log()`.
5. **Pengaturan Self-Registration Role Guru & URL Query Auto-Login (Low/Medium)**
   - **Rekomendasi:** Pastikan pada lingkungan produksi `login.tsx` tidak memproses `?email=&password=&auto_submit=true` dari URL, dan pertimbangkan menonaktifkan self-registration role `teacher` kecuali melalui Admin Dashboard.
6. **Penetapan Secret Produksi**
   - Pastikan `.env` di server produksi menggunakan `JWT_SECRET` acak minimal 64 karakter hex yang berbeda dari nilai development, dan file `.env` tidak pernah dapat diakses via HTTP (`public/.htaccess` sudah memblokir dotfile).
