# QC/QA REGRESSION REPORT — SINESA

**Tanggal Verifikasi:** 2026-12-02  
**Target:** Verifikasi ulang seluruh 14 temuan UAT historis serta perbandingan hasil pengujian sebelum dan sesudah perbaikan Phase 10.

---

## 1. Perbandingan Hasil Pengujian: Pra-Perbaikan vs Pasca-Perbaikan

| Suite Pengujian | Pre-Fix (Baseline) | Post-Fix (Verified) | Delta |
|---|---:|---:|---|
| `scratch/qa_functional_engine_perf.cjs` (24 TC) | 17 PASS, 7 FAIL | **24 PASS, 0 FAIL** | **+7 PASS** (100% lulus) |
| `scratch/qa_security_audit.cjs` (20 TC) | 6 PASS, 13 FAIL (1 skip) | **19 PASS, 1 FAIL\*** | **+13 PASS** (0 Critical/High FAIL) |
| `scratch/test_uat_transitions.cjs` (26 TC) | 26 PASS, 0 FAIL | **26 PASS, 0 FAIL** | Stabil (0 regresi) |
| `test_uat_analytics_403.cjs` (8 TC CDP) | 8 PASS, 0 FAIL | **8 PASS, 0 FAIL** | Stabil (0 regresi) |
| `tsc -b && vite build` | PASS (0 errors) | **PASS (0 errors, 4.39s)** | Stabil (0 regresi) |

> \* Satu-satunya item non-PASS adalah `SEC-20` (Medium accepted architectural limitation terkait `is_correct` di payload opsi).

---

## 2. Verifikasi 14 Temuan UAT Sebelumnya (Phase 8)

| No | Temuan UAT Historis | Status Verifikasi | Bukti Aktual Pengujian |
|---:|---|---|---|
| 1 | Konfigurasi identitas aplikasi tidak konsisten | **SUDAH DIPERBAIKI (PASS)** | `FN-ADM-05`: `PUT /api/settings.php` → `GET /api/settings.php` persisten di DB (`16.44ms`), `useSettingsStore` tersinkron di `App.tsx`. |
| 2 | Registrasi dan Guest Join | **SUDAH DIPERBAIKI (PASS)** | `FN-STD-01`: Guest join ditolak HTTP 403 saat `allow_guest_participants=false`, dan diizinkan saat `true`. `SEC-18`: Registrasi `role=admin` kini bersih mengembalikan HTTP 403 (sebelumnya fatal HTTP 200). |
| 3 | Monitoring peserta selalu 0 | **SUDAH DIPERBAIKI (PASS)** | `REG-MON-01`: `GET /api/sessions?id=...&monitoring=1` mengembalikan `participant_count=3` sesuai DB (dan kini terlindungi RBAC host/admin). KPI cards 1–6 di Admin Dashboard juga kini menampilkan `Error` alih-alih `0` saat API gagal (`BUG-021`). |
| 4 | Pelanggaran tidak tampil pada Admin | **SUDAH DIPERBAIKI (PASS)** | `REG-MON-01`: `PUT /api/participants` mencatat `CHEAT_VIOLATION` ke `activity_logs` dan tampil di payload monitoring (`total_violations=1, violLogs=1`). False-positive fullscreen saat mulai kuis juga telah diperbaiki (`BUG-009`). |
| 5 | Transisi soal setelah nomor 1 | **SUDAH DIPERBAIKI (PASS)** | `REG-TRN-01..26`: 5 soal berdurasi berbeda `[10,12,8,15,10]` berpindah mulus dari Soal #1 → #2 → #3 → #4 → #5 tanpa soal terlewati/duplikat, diverifikasi di API & Chrome CDP. |
| 6 | Timer freeze | **SUDAH DIPERBAIKI (PASS)** | `QE-TIM-01` & `REG-TRN-22..23`: `window.__sinesaTimerMetrics` berkurang konsisten (`50450ms → 48255ms` dalam 2.2s; `17s → 15s` dalam 2.5s) dengan `serverTimeOffset` stabil di Zustand. |
| 7 | Auto-save sebelum peserta menjawab | **SUDAH DIPERBAIKI (PASS)** | `QE-TIM-01` & `REG-TRN-06,12,24,26`: Chrome CDP Network monitor membuktikan **0 request `POST /api/answers`** saat Soal #1 dimuat maupun setelah transisi ke Soal #2. |
| 8 | Timeout salah diklasifikasikan | **SUDAH DIPERBAIKI (PASS)** | `QE-SCO-01` & `REG-TRN-09,10,20`: Timeout dicatat sebagai `status='skipped'`, tidak membuat record jawaban salah di tabel `answers`, dan tidak memotong nyawa Mode Santai. |
| 9 | Skor & nyawa Santai tidak sinkron | **DITEMUKAN KEMBALI & DIPERBAIKI (PASS)** | Pada baseline ditemukan bug `POST /api/participants` tidak membaca `quiz_sessions.lives_count` (selalu 3 meski kuis diset 2) dan `quiz-editor` menimpa `lives_count=0` jadi `3`. Keduanya telah diperbaiki (`BUG-004`, `BUG-010`) dan `QE-SCO-01` + `QE-LIV-01` lulus 100% (`lives=2 → 1 → 0`, `is_completed=true`). |
| 10 | Leaderboard dan podium tidak sesuai | **SUDAH DIPERBAIKI (PASS)** | `QE-ACC-01`: Rumus akurasi `leaderboard.php` diselaraskan dengan `participants/index.php` (`correct / total_questions = 60%`) dan query di-scope per `session_id`. Urutan ranking `score DESC, joined_at ASC` konsisten dengan DB. |
| 11 | Statistik akhir tidak lengkap | **SUDAH DIPERBAIKI (PASS)** | `analytics.tsx` kini mendukung distribusi jawaban tipe `matching` (`BUG-021`) dan menggunakan penyebut `questions.length`; `host-session.tsx` `getChartData()` kini menghitung `multiple_answer`. |
| 12 | Analytics menampilkan nol ketika API mengembalikan 403 | **SUDAH DIPERBAIKI (PASS)** | `test_uat_analytics_403.cjs` (RT-01 s.d. RT-08): 8/8 PASS di Chrome CDP desktop & mobile 375px — tampilan `Access Denied (403)` terpisah tegas dari `Empty State`, tanpa angka `0 Siswa` palsu, persisten setelah reload. |
| 13 | Realtime tidak pulih setelah reconnect | **SUDAH DIPERBAIKI (PASS)** | `RT-SSE-01`: SSE stream merespons dalam `15.8ms` dengan padding anti-buffering 4KB; `realtime-channel.ts` kini bebas race condition polling paralel & regresi stage (`BUG-019`). |
| 14 | Jawaban dan statistik tidak ter-update tanpa reload | **SUDAH DIPERBAIKI (PASS)** | SSE `StageChanged`, `ParticipantsSynced`, `AnswerSubmitted`, & hybrid watchdog sinkron otomatis; reload peserta dengan `score=0` tidak lagi kehilangan status `hasAnswered` (`BUG-018`). |

---

## 3. Daftar File yang Diubah pada Phase 10 (28 File)

**Backend PHP (15 file):**
- `public/api/config/jwt.php` — Hapus hardcoded secret fallback (fail-closed).
- `public/api/middleware/auth.php` — Blokir refresh token sebagai Bearer access token.
- `public/api/auth/login.php` — Hapus hardcoded backdoor `'Password123!'` & auto-seeding admin.
- `public/api/auth/register.php` — Tambah `require_once middleware/auth.php` (fix fatal crash `role=admin`).
- `public/api/utils/response.php` — Allowlist origin CORS (hentikan arbitrary origin reflection + credentials).
- `public/api/realtime/stream.php` — CORS allowlist + perbaikan otorisasi `role=host` (blokir token student/refresh).
- `public/api/participants/index.php` — Server-authoritative `score=0`/`lives` dari sesi pada `POST`, blokir tampering `score`/`lives`/`student_id` & penurunan `violation_count` pada `PUT`, wajib auth+owner pada `DELETE`.
- `public/api/answers/submit.php` — Wajib Bearer auth + cocok `student_id` untuk peserta terdaftar.
- `public/api/answers/index.php` — Batasi `GET ?session_id=` & `?participant_ids=` hanya untuk host/admin.
- `public/api/questions/index.php` — Cek kepemilikan quiz pada `POST ?type=options` & `POST` question upsert.
- `public/api/sessions/index.php` — Enforce `require_role(['teacher','admin'])` pada `PUT`/`DELETE`, cek `host_id` pada `PUT terminate_by_ids`, & lindungi `?monitoring=1`.
- `public/api/admin/users.php` — Fix `SQLSTATE[HY093]` pencarian user (`:search1..3`).
- `public/api/profile.php` — Fix `SQLSTATE[HY093]` pencarian profil + tutup IDOR `GET ?id=` untuk student.
- `public/api/leaderboard.php` — Scope subquery `answers` ke `session_id` + samakan rumus akurasi (`total_questions`).
- `public/api/upload.php` — Ganti auth Supabase mati dengan JWT `require_auth()`, cek role, & validasi MIME biner `finfo_file`.

**Frontend React/TypeScript (13 file):**
- `src/shared/services/media-storage.ts` — Hapus redirect localhost ke server produksi hardcoded.
- `src/shared/hooks/useFullscreen.ts` — Lacak `wasFullscreenRef` agar tidak memicu false-positive violation saat mulai kuis.
- `src/shared/hooks/useCountdown.ts` — Guard `isNaN(targetTime)` & `visibilitychange` listener.
- `src/shared/components/latex-renderer.tsx` — Escape HTML entities pada fallback `catch` sebelum `dangerouslySetInnerHTML`.
- `src/core/realtime/realtime-channel.ts` — Tambah `pollGeneration`, sinkronisasi `lastPolled*` saat SSE tiba, reset `lastEventId`/`highestQuestionIndex` di `cleanup()`.
- `src/features/answer/stores/answer-actions.ts` — Hentikan 401 refresh storm untuk guest + pakai `session.lives_count` & `updatedPart.lives`.
- `src/features/question/stores/question-actions.ts` — Hentikan 401 refresh storm untuk guest.
- `src/features/session/stores/session-actions.ts` — Muat ulang riwayat jawaban saat reload walau `score === 0`.
- `src/features/session/pages/play-session.tsx` — Perbaiki `rejoinAttempted`, baca `session.anti_cheat_enabled`, tunda highlight hijau kunci hingga `question_result`/`localTimer <= 0`.
- `src/features/session/pages/host-session.tsx` — Tangani error `publishQuestionStage().catch()`, dukung `multiple_answer` di `getChartData()`.
- `src/features/quiz/pages/quiz-editor.tsx` — Izinkan `lives_count = 0` & role `admin` saat menyunting kuis.
- `src/features/admin/pages/dashboard.tsx` — Tampilkan status `Error` pada KPI cards 1–6 saat API gagal (bukan angka `0`).
- `src/features/teacher/pages/analytics.tsx` — Dukung distribusi soal `matching` & gunakan penyebut `questions.length`.

---

## 4. Risiko Regresi Tersisa

1. **Test lama yang mengandalkan port `127.0.0.1:8000` (`test_uat_timeout_classification_and_completion.cjs`)**: Skrip historis tersebut mengarah ke `php -S 127.0.0.1:8000` (tidak aktif di stack Apache port 80); skenario yang sama sudah diverifikasi penuh via `scratch/test_uat_transitions.cjs` dan `scratch/qa_functional_engine_perf.cjs` pada port 80.
2. **Peserta Guest yang mencoba mengubah `score`/`lives` melalui skrip klien lama**: Kini ditolak dengan HTTP 403 (perilaku yang diharapkan secara keamanan); seluruh alur normal gameplay tetap menggunakan `POST /api/answers/submit.php` yang menghitung skor/nyawa di server.
3. **Skala di atas 30 peserta bersamaan pada shared hosting**: Belum diuji di atas 30 peserta; koneksi SSE jangka panjang di PHP-FPM/Apache dapat memakan worker bila tidak dipantau.
