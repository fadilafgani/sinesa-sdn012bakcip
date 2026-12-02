# QC/QA TEST CASES — SINESA

Seluruh test case dijalankan langsung terhadap lingkungan live (`Apache 2.4 + PHP 8 + MySQL 8.0 + Vite + Headless Chrome CDP`) melalui skrip terverifikasi:
- `scratch/qa_functional_engine_perf.cjs` (`scratch/qa_baseline_evidence.json`)
- `scratch/qa_security_audit.cjs`
- `scratch/test_uat_transitions.cjs`
- `test_uat_analytics_403.cjs`

---

## 1. Functional QC (Admin, Guru, Murid, Guest)

| Test ID | Module | Role | Scenario | Preconditions | Test Steps | Expected Result | Actual Result (Post-Fix) | Status | Severity | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|
| `FN-ADM-01` | Admin/Auth | Admin | Login Admin & penerbitan JWT + HttpOnly refresh cookie | Akun `admin@sinesa.com` aktif | `POST /api/auth/login.php` | HTTP 200, `access_token`, cookie `sinesa_refresh_token` | HTTP 200, `hasToken=true`, `hasCookie=true` | **PASS** | Critical | `latency=157.85ms` |
| `FN-ADM-02` | Admin/Dashboard | Admin | Statistik dashboard live dari DB | Token Admin valid | `GET /api/admin/stats.php` | HTTP 200, count users/quizzes/sessions > 0 | HTTP 200, `users=34, quizzes=55, sessions=90` | **PASS** | High | `latency=22.02ms` |
| `FN-ADM-03` | Admin/Users | Admin | Pencarian pengguna berdasarkan keyword | Token Admin valid, user `QA` ada | `GET /api/admin/users.php?search=QA` | HTTP 200 array user cocok tanpa SQL error | HTTP 200, `error=none` (sebelumnya HTTP 500 `HY093`) | **PASS** | High | JSON array matched `QA Guru Satu` |
| `FN-ADM-04` | Admin/Profile | Admin | Pencarian seluruh profil berdasarkan keyword | Token Admin valid | `GET /api/profile.php?all=true&search=QA` | HTTP 200 array profil cocok tanpa SQL error | HTTP 200, `error=none` (sebelumnya HTTP 500 `HY093`) | **PASS** | High | JSON array matched `QA Guru Satu` |
| `FN-ADM-05` | Admin/Settings | Admin | Perubahan identitas sekolah & konfigurasi tersimpan permanen | Token Admin valid | `PUT /api/settings.php` → `GET /api/settings.php` | Nilai `school_name` persisten di DB | `PUT=200`, `fetched="SDN 012 QA Test ..."` (di-restore) | **PASS** | High | `latency=16.44ms` |
| `FN-TCH-01` | Teacher/QuizCRUD | Guru | Buat kuis dengan mapel, target kelas, Mode Santai, nyawa=2, anti-cheat | Token Guru 1 valid | `POST /api/quizzes/index.php` | HTTP 201, `subject=Matematika`, `target_class=Kelas 6B`, 6-digit PIN | HTTP 201, `subject=Matematika`, `class=Kelas 6B`, `pin=345759` | **PASS** | High | DB `quizzes` row created |
| `FN-TCH-02` | Teacher/Questions | Guru | Buat 5 soal (PG, TF, Multi-Answer, Matching, LaTeX) durasi berbeda | Kuis milik Guru 1 | `POST /api/questions/index.php` x5 | 5 soal tersimpan dengan durasi `[10,12,15,20,8]` | `count=5`, `durations=[10,12,15,20,8]` | **PASS** | High | 5 rows + options created |
| `FN-TCH-03` | Teacher/Reorder | Guru | Perubahan urutan soal (`order_index`) persisten | 5 soal ada | Swap `order_index` Q1 & Q2 via `PUT`, lalu `GET` | Q2 tampil pertama, Q1 kedua | `first=true, second=true` | **PASS** | Medium | Verified via ordered `GET` |
| `FN-TCH-04` | Teacher/Isolation | Guru | Daftar kuis Guru 2 terisolasi dari kuis Guru 1 | Token Guru 2 valid | `GET /api/quizzes/index.php` sebagai Guru 2 | Kuis Guru 1 tidak muncul di daftar Guru 2 | `t2SeesT1=false` | **PASS** | High | Response array filtered by `teacher_id` |
| `FN-STD-01` | Student/GuestJoin | Guest | Guest Join ditolak saat setting `allow_guest_participants=false` | Admin set guest=`false` | `POST /api/participants/index.php` tanpa token | HTTP 403 | HTTP 403 | **PASS** | High | `"Partisipan tamu dinonaktifkan oleh Administrator..."` |
| `FN-STD-02` | Student/Lobby | Guest | Duplikat `display_name` di lobby ditolak | Peserta bernama sama ada | `POST /api/participants/index.php` nama sama | HTTP 409 Conflict (`23505`) | HTTP 409 | **PASS** | Medium | `{"code":"23505","message":"Nama tampilan sudah digunakan..."}` |

---

## 2. Quiz Engine Deep QC

| Test ID | Module | Role | Scenario | Preconditions | Test Steps | Expected Result | Actual Result (Post-Fix) | Status | Severity | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|
| `QE-ANS-01` | QuizEngine/Idempotency | Murid | Submit jawaban ganda untuk soal yang sama ditolak | Murid sudah jawab Q1 | `POST /api/answers/submit.php` 2x untuk Q1 | HTTP 409 `ALREADY_ANSWERED` | HTTP 409 | **PASS** | Critical | `{"code":"ALREADY_ANSWERED"}` |
| `QE-SCO-01` | QuizEngine/Scoring | Murid | Skor & nyawa Mode Santai (`lives_count=2`): benar, salah, timeout | Sesi Santai `lives_count=2`, 3 peserta | Submit benar (A), salah (B), timeout (C) | A: `+100, lives=2`; B: `0, lives=1`; C: `0, lives=2, skipped` | `pAuth(100,2), pG1(0,1), pG2(0,2,skipped)` | **PASS** | Critical | DB `participants` & `answers` match |
| `QE-SCO-02` | QuizEngine/QuestionTypes | Murid | Penilaian server-side untuk Multiple Answer (+150) & Matching (+200) | Soal MA & Matching aktif | Submit `selected_option_ids` & `matching_answers` | Q3 `+150`, Q4 `+200`, total skor `450` | `Q3=150/true, Q4=200/true, total=450` | **PASS** | High | Server-side grading validated |
| `QE-LIV-01` | QuizEngine/Lives | Guest | Nyawa habis (0) di Mode Santai otomatis menandai selesai & memblokir jawaban berikutnya | Peserta B sisa 1 nyawa | Jawab Q2 salah, lalu coba jawab Q3 | `lives=0, is_completed=true`, Q3 ditolak HTTP 400 | `lives=0, completed=true, nextHTTP=400` | **PASS** | High | Verified post-fix (`lives_count` dari sesi) |
| `QE-ACC-01` | QuizEngine/Accuracy | Guru | Konsistensi perhitungan akurasi antara `/api/leaderboard` dan `/api/participants` | Peserta jawab 3 benar dari 5 soal | Bandingkan `accuracy_rate` vs `accuracy` | Keduanya `60%` (`3/5`) | `leaderboard=60%, participant=60%` | **PASS** | Medium | Sebelumnya `100%` vs `60%` |
| `QE-TIM-01` | QuizEngine/Timer | Guest | CDP Browser: Timer berjalan tanpa freeze & 0 POST auto-save saat soal dimuat | Sesi aktif, Chrome CDP di `/play` | Baca `__sinesaTimerMetrics` di `t=0` dan `t=2.2s`, cek Network | Delta ≥ 1500ms, 0 POST `/api/answers` | `t0=51s (50450ms), t1=49s (48255ms), prematurePosts=0` | **PASS** | Critical | Chrome CDP telemetry & Network log |

---

## 3. Security QA (Direct Endpoint Probes)

| Test ID | Module | Role | Scenario | Preconditions | Test Steps | Expected Result | Actual Result (Post-Fix) | Status | Severity | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|
| `SEC-01` | Security/Auth | Guest | Akses unauthenticated ke `/api/admin/stats.php` | Tanpa token | `GET /api/admin/stats.php` | HTTP 401 | HTTP 401 | **PASS** | Critical | Rejected by `require_role('admin')` |
| `SEC-02` | Security/RBAC | Murid | Murid mengakses `/api/admin/users.php` | Token Murid | `GET /api/admin/users.php` | HTTP 403 | HTTP 403 | **PASS** | Critical | Rejected by RBAC |
| `SEC-03` | Security/RBAC | Guru | Guru mengakses `/api/admin/stats.php` | Token Guru | `GET /api/admin/stats.php` | HTTP 403 | HTTP 403 | **PASS** | Critical | Rejected by RBAC |
| `SEC-04` | Security/RBAC | Guru | Guru mengubah pengaturan global `/api/settings.php` | Token Guru | `PUT /api/settings.php` | HTTP 403 | HTTP 403 | **PASS** | Critical | Rejected by RBAC |
| `SEC-05` | Security/Auth | Murid | Refresh token dipakai sebagai Bearer access token di `/api/profile.php` | Cookie refresh token Murid | `GET /api/profile.php` dengan `Bearer <refresh>` | HTTP 401 | HTTP 401 | **PASS** | High | Fixed in `middleware/auth.php` |
| `SEC-06` | Security/CORS | Guest | Origin eksternal (`evil-attacker.example.com`) tidak direfleksikan dengan credentials | Header `Origin: https://evil-attacker.example.com` | `GET /api/settings.php` | Tidak ada `ACAO` + `ACAC: true` | `ACAO=undefined, ACAC=undefined` | **PASS** | High | Fixed in `utils/response.php` |
| `SEC-07` | Security/Auth | Guru | Token yang sudah logout ditolak (`revoked_tokens`) | Login → Logout | `GET /api/auth/me.php` dengan token lama | HTTP 401 | `Logout=200, MeAfter=401` | **PASS** | High | Verified against DB `revoked_tokens` |
| `SEC-08` | Security/Isolation | Murid | Murid membaca profil Admin via ID | Token Murid | `GET /api/profile.php?id=<admin_id>` | HTTP 403 | HTTP 403 | **PASS** | Medium | Fixed in `profile.php` |
| `SEC-09` | Security/Isolation | Guru | Guru 2 membaca kuis milik Guru 1 | Token Guru 2 | `GET /api/quizzes/index.php?id=<t1Quiz>` | HTTP 403 | HTTP 403 | **PASS** | High | Ownership verified |
| `SEC-10` | Security/Isolation | Guru | Guru 2 menyuntikkan opsi ke soal milik Guru 1 | Token Guru 2 | `POST /api/questions/index.php?type=options` | HTTP 403 | HTTP 403 (pre-fix: 201) | **PASS** | High | Fixed in `questions/index.php` |
| `SEC-11` | Security/Isolation | Guru | Guru 2 membajak soal milik Guru 1 via POST upsert ID | Token Guru 2 | `POST /api/questions/index.php` dengan `id=<t1Q>` | HTTP 403 | HTTP 403 (pre-fix: 201) | **PASS** | High | Fixed in `questions/index.php` |
| `SEC-12` | Security/Isolation | Guru | Guru 2 mengakhiri sesi milik Guru 1 via `PUT terminate_by_ids` | Token Guru 2 | `PUT /api/sessions/index.php?action=terminate_by_ids` | `terminated=0`, sesi Guru 1 tetap `active` | `PUT=200, terminated=0, sessStatus=active` (pre-fix: `completed`) | **PASS** | High | Fixed in `sessions/index.php` |
| `SEC-13` | Security/Integrity | Guest | `POST /api/participants` mengabaikan `score=99999` & `lives=99` dari client | Sesi aktif `lives=3` | `POST /api/participants` dengan `score:99999, lives:99` | `score=0, lives=3` | `score=0, lives=3` (pre-fix: `99999, 99`) | **PASS** | Critical | Fixed in `participants/index.php` |
| `SEC-14` | Security/Integrity | Guest | Unauthenticated `PUT /api/participants` tidak dapat ubah `score`/`lives` | `participant_id` diketahui | `PUT /api/participants?id=...` `{score:88888, lives:50}` | HTTP 403 | HTTP 403 (pre-fix: `200, score=88888`) | **PASS** | Critical | Fixed in `participants/index.php` |
| `SEC-15` | Security/RBAC | Guest | Unauthenticated `DELETE /api/participants` ditolak | `participant_id` diketahui | `DELETE /api/participants?id=...` tanpa token | HTTP 401 | HTTP 401 (pre-fix: `200`) | **PASS** | High | Fixed in `participants/index.php` |
| `SEC-16` | Security/Upload | Guest | Unauthenticated upload PHP polyglot (`.jpg`) ke `/api/upload.php` ditolak | Payload `<?php echo "PWN"; ?>` | `POST /api/upload.php` tanpa token | HTTP 401/415 | HTTP 401 (pre-fix: `200, success=true`) | **PASS** | Critical | Fixed in `upload.php` (JWT + `finfo`) |
| `SEC-17` | Security/WebSec | Guest | SQL Injection pada login form diblokir | Payload `' OR '1'='1' -- ` | `POST /api/auth/login.php` | HTTP 401 | HTTP 401 | **PASS** | Critical | `ATTR_EMULATE_PREPARES => false` |
| `SEC-18` | Security/RBAC | Guest | Registrasi mandiri sebagai `admin` ditolak | Tanpa token | `POST /api/auth/register.php` `role=admin` | HTTP 403 | HTTP 403 (pre-fix: HTTP 200 fatal crash) | **PASS** | Critical | Fixed in `register.php` |
| `SEC-19` | Security/Isolation | Guest | Unauthenticated `GET /api/answers?session_id=` diblokir | Tanpa token | `GET /api/answers/index.php?session_id=...` | HTTP 401 | HTTP 401 (pre-fix: `200`) | **PASS** | Medium | Fixed in `answers/index.php` |
| `SEC-20` | Security/Integrity | Murid | Eksposur `is_correct` pada `GET /api/questions?type=options` | Token Murid | `GET /api/questions?question_id=...&type=options` | `is_correct` disembunyikan sebelum reveal | `exposesCorrect=true` (Accepted Medium limitation) | **FAIL** | Medium | Terdokumentasi di `QC_QA_SECURITY_REPORT.md` |
| `SEC-ESC-01` | Security/Auth | Murid | Eskalasi hak akses refresh token Murid ke `PUT /api/sessions` | Cookie refresh token Murid | `PUT /api/sessions/index.php?id=...` | HTTP 401/403 | HTTP 401 (pre-fix: `200, stage=leaderboard`) | **PASS** | Critical | Fixed in `auth.php` & `sessions/index.php` |
| `SEC-SUB-01` | Security/Isolation | Guest | Request tanpa auth tidak dapat submit jawaban atas nama murid terdaftar | Peserta memiliki `student_id` | `POST /api/answers/submit.php` tanpa Bearer | HTTP 401 | HTTP 401 (pre-fix: `201`) | **PASS** | Critical | Fixed in `answers/submit.php` |

---

## 4. Realtime, Performance, UI/UX & UAT Regression Suites

| Test ID | Module | Role | Scenario | Expected Result | Actual Result (Post-Fix) | Status | Severity | Evidence |
|---|---|---|---|---|---|---|---|---|
| `RT-SSE-01` | Realtime/SSE | Murid | Koneksi SSE stream anti-buffering & pengiriman event awal | HTTP 200 `text/event-stream`, ≥1 event < 3s | HTTP 200, `ParticipantsSynced (15.8ms)`, `StageChanged (20.3ms)` | **PASS** | High | Live SSE probe |
| `PERF-01` | Performance/Load | Murid | Simulasi 1, 3, 10, dan 30 peserta serentak (join + submit + list + leaderboard) | 30/30 sukses tanpa error | 30/30 joined (`129.5ms`), 30/30 submitted (`289.5ms`, avg `168.5ms`), list `70.65ms`, lb `25.73ms` | **PASS** | High | `qa_baseline_evidence.json` |
| `UI-01` | UI/UX | Guest | Render halaman Login desktop `1280px`, tanpa overflow horizontal & 0 token di WebStorage | `bodyLen>50`, `overflowX=false`, `storageTokens=false` | `bodyLen=360`, `overflowX=false`, `storageTokens=false`, first load `763.1ms` | **PASS** | Medium | Chrome CDP audit |
| `UI-02` | UI/UX | Guest | Responsif halaman Login mobile `375px` tanpa overflow horizontal | `overflowX=false` | `overflowX=false` | **PASS** | Low | Chrome CDP 375x812 |
| `REG-MON-01` | Admin/Monitoring | Admin | Monitoring sesi menampilkan jumlah peserta riil & log `CHEAT_VIOLATION` terkonfirmasi | `participants=3`, `total_violations=1`, `violLogs>=1` | `participants=3`, `total_violations=1`, `violLogs=1` | **PASS** | High | `GET /api/sessions?monitoring=1` |
| `REG-TRN-01..26` | QuizEngine/UAT | Guru & Murid | 26 skenario lengkap transisi 5 soal durasi beda, timer tidak freeze, 0 auto-save prematur, Mode Serius & Santai (`scratch/test_uat_transitions.cjs`) | 26/26 PASS | **26 PASSED, 0 FAILED** | **PASS** | Critical | `test_uat_transitions.cjs` + CDP |
| `REG-ANL-01..08` | Teacher/Analytics | Guru | 8 skenario HTTP 403 Access Denied, Empty State, 404, 401 Redirect, Reload Consistency (`test_uat_analytics_403.cjs`) | 8/8 PASS (RT-01..RT-08) | **8 PASSED, 0 FAILED** | **PASS** | High | `test_uat_analytics_403.cjs` + screenshots |
| `BLD-01` | Build/TypeCheck | System | Kompilasi TypeScript & bundle produksi Vite | Exit code 0 | `tsc -b && vite build` sukses dalam `4.39s` | **PASS** | High | Zero TS/Vite errors |
