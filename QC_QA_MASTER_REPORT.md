# QC/QA MASTER REPORT — SINESA (Full Re-Audit)

**Tanggal Audit:** 2026-12-02  
**Repository / Branch:** `evaluasi-bakcip` (`main`, baseline commit `0f4ec46`)  
**Stack Terverifikasi:** React 19.2 + TypeScript 6 + Vite 8 + Zustand 5 (Frontend), PHP 8 + PDO MySQL 8.0 (`sinesa_db`, 12 tabel, 12 Foreign Keys) + Apache 2.4 + Native SSE Realtime (Backend).  
**Metodologi:** Architect Review, Root Cause Thinking (RTK), Ponytail, Caveman, Risk-Based Testing, dan Regression Testing (*Test before fix → Root cause before patch → Verify after fix → Regression before release*).

---

## 1. Ringkasan Eksekutif

Audit menyeluruh terhadap arsitektur, kode frontend & backend, kontrak API, skema database, mekanisme realtime, keamanan (RBAC/IDOR/Auth/Upload/CORS), performa konkurensi (hingga 30 peserta serentak), serta UI/UX telah dilaksanakan secara langsung terhadap server Apache + MySQL + Vite + Headless Chrome (CDP).

Pada tahap **Audit Baseline (Sebelum Perbaikan)**, ditemukan **10 defect Critical** dan **11 defect High** (didominasi celah keamanan autentikasi/otorisasi/tampering skor pada API, crash pencarian user `SQLSTATE[HY093]`, false-positive anti-cheat fullscreen, bug nyawa Mode Santai `lives_count`, kebocoran upload localhost ke domain produksi, dan beberapa celah sinkronisasi realtime/state).

Seluruh **10 defect Critical** dan **11 defect High** tersebut telah diperbaiki secara terkelompok berdasarkan akar masalah (4 grup perbaikan pada 28 file) dan diverifikasi ulang menggunakan test suite otomatis (API, DB, SSE, Load Test, dan Headless Chrome CDP) serta regression test UAT.

---

## 2. Cakupan Pengujian & Statistik Test Case

Total **78 test case terverifikasi** dijalankan pada lingkungan lokal live (`127.0.0.1:80` Apache/PHP + `127.0.0.1:3306` MySQL 8.0 + `127.0.0.1:5173` Vite + Chrome CDP):

| Suite / Modul | Total TC | PASS (Pre-Fix) | FAIL (Pre-Fix) | PASS (Post-Fix) | FAIL (Post-Fix) | BLOCKED / NOT TESTED |
|---|---:|---:|---:|---:|---:|---:|
| Functional QC (Admin, Guru, Murid, Guest) | 11 | 9 | 2 | **11** | 0 | 0 |
| Quiz Engine Deep QC (Lifecycle, Timer, Scoring, Lives, Accuracy) | 6 | 3 | 3 | **6** | 0 | 0 |
| Security QA (Auth, Token Confusion, RBAC, IDOR, CORS, Upload, SQLi) | 22 | 6 | 16 | **21** | 1* | 0 |
| Realtime SSE & Hybrid Sync QC | 1 | 1 | 0 | **1** | 0 | 0 |
| Performance & Load QA (1, 3, 10, 30 concurrent) | 1 | 1 | 0 | **1** | 0 | 0 |
| UI/UX, Responsive & Storage Hygiene (CDP) | 2 | 2 | 0 | **2** | 0 | 0 |
| Regression Suite: Transisi, Timer & Auto-Save (5 soal, Serius + Santai) | 26 | 26 | 0 | **26** | 0 | 0 |
| Regression Suite: Analytics HTTP 403 / Empty / 404 / Reload (CDP) | 8 | 8 | 0 | **8** | 0 | 0 |
| Build & Type Integrity (`tsc -b && vite build`) | 1 | 1 | 0 | **1** | 0 | 0 |
| **TOTAL** | **78** | **57** | **21** | **77** | **1\*** | **0** |

> \* `SEC-20` (Severity: **Medium**): `GET /api/questions?question_id=...&type=options` tetap menyertakan field `is_correct` untuk mempertahankan kompatibilitas highlight kunci jawaban pada layar `question_result` frontend. Tidak ada defect **Critical** maupun **High** yang tersisa.

---

## 3. Ringkasan Defect Berdasarkan Severity

| Severity | Ditemukan (Audit) | Fixed & Verified | Open / Accepted | Keterangan |
|---|---:|---:|---:|---|
| **Critical** | 10 | **10** | 0 | Seluruh celah bypass auth, eskalasi refresh token, tampering skor/nyawa, backdoor login, upload tanpa auth, false-positive fullscreen, & lives mismatch telah ditutup. |
| **High** | 11 | **11** | 0 | Seluruh IDOR antar-guru, CORS reflection, crash `HY093` search, register crash, reload drop state, race polling, XSS fallback KaTeX, & card error 0 telah diperbaiki. |
| **Medium** | 7 | 3 | 4 | 3 diperbaiki (Profile IDOR, akurasi leaderboard/analytics, pembatasan `GET /api/answers?session_id=`); 4 terdokumentasi sebagai batasan terkendali (`SEC-20`, rate limiting login/PIN, sanitasi error DB mentah, N+1 query di list peserta skala besar). |
| **Low** | 4 | 1 | 3 | 1 diperbaiki (`quiz-editor` izin admin); 3 minor housekeeping (315 ESLint warning/error `no-explicit-any`, file orphan `users.tsx`/`host-store.ts`, dead code `isSelfPaced = false`). |

---

## 4. Ringkasan Performa & Stabilitas (Phase 6 — Terukur Aktual)

Pengujian beban serentak nyata dijalankan terhadap Apache + PHP + MySQL (`scratch/qa_functional_engine_perf.cjs`):

| Konkurensi Peserta | Join Sukses | Join Total | Submit Sukses | Submit Total | Avg Submit Latency | List Participants | Leaderboard |
|---|---:|---:|---:|---:|---:|---:|---:|
| **1 peserta** | 1 / 1 | 18.9 ms | 1 / 1 | 20.5 ms | 20.3 ms | 33.5 ms | 29.2 ms |
| **3 peserta** | 3 / 3 | 50.0 ms | 3 / 3 | 40.7 ms | 32.4 ms | 36.4 ms | 15.7 ms |
| **10 peserta** | 10 / 10 | 64.1 ms | 10 / 10 | 110.1 ms | 72.4 ms | 26.1 ms | 31.5 ms |
| **30 peserta** | 30 / 30 | 129.5 ms | 30 / 30 | 289.5 ms | 168.5 ms | 70.7 ms | 25.7 ms |

* **Login API Latency:** `157.85 ms` (bcrypt cost 10).
* **Admin Stats API Latency:** `22.02 ms`.
* **SSE First Event Latency:** `15.8 ms` (`ParticipantsSynced`), `20.3 ms` (`StageChanged`).
* **Browser First Load (`window.__SINESA_PERF_METRICS__`):** `763.1 ms` total (`TTFB 15.2 ms`, `DOMContentLoaded 640.7 ms`).
* **Catatan Kapasitas:** Teruji stabil hingga **30 peserta serentak** dengan 0% error. Tidak diklaim untuk 500 peserta pada shared hosting tanpa uji beban terpisah dan penggantian model SSE-per-worker PHP.

---

## 5. Kesimpulan Kesiapan Produksi

**Status Akhir: `READY WITH LIMITATIONS`**

**Dasar Penetapan:**
1. **0 Defect Critical** dan **0 Defect High** terbuka — seluruh pengujian inti (Auth/RBAC, Isolasi Data, Quiz Engine Lifecycle, Timer tanpa freeze, Bebas Auto-Save Prematur, Scoring/Lives Mode Serius & Santai, Realtime SSE, Admin Monitoring, Analytics 403, dan 30-concurrent load) berstatus **PASS** berbasis bukti nyata.
2. Status ditetapkan **READY WITH LIMITATIONS** (bukan *READY* mutlak) karena masih terdapat **4 risiko Medium yang terdokumentasi dan dapat diterima untuk rilis tahap ini** (lihat `QC_QA_SECURITY_REPORT.md` & `QC_QA_BUG_REGISTER.md`):
   - `SEC-20`: Payload `GET /api/questions?type=options` masih memuat `is_correct` untuk kompatibilitas highlight client-side saat `question_result`.
   - Belum ada rate limiter server-side pada endpoint login/PIN (disarankan di level reverse proxy / Cloudflare / mod_evasive).
   - Error catch block di beberapa endpoint PHP masih menyertakan detail pesan PDO saat HTTP 500.
   - `GET /api/participants?session_id=` masih menjalankan query statistik per baris (N+1) — masih cepat pada ≤30 peserta (`70.7 ms`), namun perlu batch query sebelum diskalakan ke ratusan peserta per ruang.

---

## 6. Indeks Deliverables

1. `QC_QA_MASTER_REPORT.md` — Ringkasan eksekutif & keputusan kesiapan (dokumen ini).
2. `QC_QA_TEST_CASES.md` — Daftar lengkap 78 test case dengan hasil aktual & bukti.
3. `QC_QA_BUG_REGISTER.md` — Register seluruh temuan bug, root cause, severity, dampak, & file perbaikan.
4. `QC_QA_REGRESSION_REPORT.md` — Verifikasi ulang 14 temuan UAT sebelumnya + perbandingan pra/pasca perbaikan.
5. `QC_QA_SECURITY_REPORT.md` — Laporan audit keamanan mendalam, bukti eksploitasi pra-fix vs mitigasi pasca-fix, & rekomendasi lanjutan.
