import React, { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  FileSpreadsheet,
  Upload,
  Download,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  RefreshCw,
  X,
  Loader2,
  ShieldCheck,
  Info,
} from 'lucide-react';
import {
  AdminService,
  type ImportPreviewResponse,
  type ImportExecuteResponse,
} from '@/features/admin/services/admin.service';
import { showConfirm, showError, showSuccess } from '@/shared/utils/swal';

interface UserImportModalProps {
  onClose: () => void;
  onImportSuccess: () => Promise<void> | void;
}

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Frontend pre-validation before uploading to backend:
 * checks extension, non-empty size, 5 MB limit, and binary magic bytes (.xlsx ZIP or .xls OLE2).
 */
async function preValidateExcelFile(file: File): Promise<string | null> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (ext !== 'xlsx' && ext !== 'xls') {
    return 'Format file tidak didukung. Hanya file Excel (.xlsx atau .xls) yang diperbolehkan.';
  }
  if (file.size <= 0) {
    return 'File Excel kosong (0 byte).';
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return 'Ukuran file melebihi batas maksimum 5 MB.';
  }

  try {
    const headerBuf = await file.slice(0, 8).arrayBuffer();
    const bytes = new Uint8Array(headerBuf);
    const isXlsxZip =
      bytes.length >= 4 &&
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      bytes[2] === 0x03 &&
      bytes[3] === 0x04;
    const isXlsOle2 =
      bytes.length >= 8 &&
      bytes[0] === 0xd0 &&
      bytes[1] === 0xcf &&
      bytes[2] === 0x11 &&
      bytes[3] === 0xe0 &&
      bytes[4] === 0xa1 &&
      bytes[5] === 0xb1 &&
      bytes[6] === 0x1a &&
      bytes[7] === 0xe1;

    if (!isXlsxZip && !isXlsOle2) {
      return 'File rusak atau bukan dokumen Excel (.xlsx / .xls) yang valid.';
    }
  } catch {
    return 'Gagal membaca file Excel yang dipilih.';
  }

  return null;
}

export const UserImportModal: React.FC<UserImportModalProps> = ({ onClose, onImportSuccess }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<'upload' | 'preview' | 'result'>('upload');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isDownloadingTemplate, setIsDownloadingTemplate] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isDownloadingReport, setIsDownloadingReport] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [previewData, setPreviewData] = useState<ImportPreviewResponse | null>(null);
  const [previewFilter, setPreviewFilter] = useState<'all' | 'valid' | 'duplicate' | 'invalid'>('all');
  const [importResult, setImportResult] = useState<ImportExecuteResponse | null>(null);

  const handleDownloadTemplate = async () => {
    setIsDownloadingTemplate(true);
    try {
      const res = await AdminService.downloadImportTemplate();
      if (!res.success) {
        showError('Gagal', res.error || 'Gagal mengunduh template Excel.');
      }
    } finally {
      setIsDownloadingTemplate(false);
    }
  };

  const handleFileSelected = async (file: File | null) => {
    if (!file) return;
    setUploadError(null);

    const clientErr = await preValidateExcelFile(file);
    if (clientErr) {
      setUploadError(clientErr);
      setSelectedFile(null);
      return;
    }

    setSelectedFile(file);
    setIsValidating(true);

    try {
      const res = await AdminService.previewUsersImport(file);
      if (!res.success || !res.data) {
        setUploadError(res.error?.message || 'Gagal memvalidasi file Excel.');
        setSelectedFile(null);
        return;
      }

      setPreviewData(res.data);
      setPreviewFilter('all');
      setStep('preview');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan saat memvalidasi file.';
      setUploadError(msg);
      setSelectedFile(null);
    } finally {
      setIsValidating(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0] || null;
    void handleFileSelected(file);
  };

  const handleResetToUpload = () => {
    setSelectedFile(null);
    setPreviewData(null);
    setImportResult(null);
    setUploadError(null);
    setPreviewFilter('all');
    setStep('upload');
  };

  const handleDownloadValidationReport = async () => {
    if (!previewData) return;
    setIsDownloadingReport(true);
    try {
      const res = await AdminService.downloadImportReport(
        'validation',
        previewData.summary,
        previewData.rows
      );
      if (!res.success) {
        showError('Gagal', res.error || 'Gagal mengunduh laporan validasi.');
      }
    } finally {
      setIsDownloadingReport(false);
    }
  };

  const handleDownloadImportReport = async () => {
    if (!importResult) return;
    setIsDownloadingReport(true);
    try {
      const res = await AdminService.downloadImportReport(
        'import',
        importResult.summary,
        importResult.report_rows
      );
      if (!res.success) {
        showError('Gagal', res.error || 'Gagal mengunduh laporan hasil import.');
      }
    } finally {
      setIsDownloadingReport(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!selectedFile || !previewData) return;
    const { ready_count, invalid_count, duplicate_count } = previewData.summary;

    if (ready_count <= 0) {
      showError('Tidak Dapat Diimport', 'Tidak ada data valid yang siap diimport. Perbaiki file Excel terlebih dahulu.');
      return;
    }

    const warningNote =
      invalid_count > 0 || duplicate_count > 0
        ? ` Terdapat ${invalid_count} baris tidak valid dan ${duplicate_count} baris duplikat yang akan dilewati secara otomatis.`
        : '';

    const confirmRes = await showConfirm(
      'Konfirmasi Import Pengguna',
      `Anda akan mengimport ${ready_count} akun pengguna valid ke dalam SINESA.${warningNote} Lanjutkan proses import?`,
      `Ya, Import ${ready_count} Pengguna`,
      'Batal'
    );
    if (!confirmRes.isConfirmed) return;

    setIsImporting(true);
    try {
      const res = await AdminService.executeUsersImport(selectedFile);
      if (!res.success || !res.data) {
        showError('Import Gagal', res.error?.message || 'Gagal menyimpan data import pengguna.');
        return;
      }

      setImportResult(res.data);
      setStep('result');
      await onImportSuccess();
      showSuccess(
        'Import Selesai',
        `${res.data.summary.success_count} pengguna berhasil ditambahkan ke SINESA.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan saat mengimport pengguna.';
      showError('Import Gagal', msg);
    } finally {
      setIsImporting(false);
    }
  };

  const filteredPreviewRows = (previewData?.rows || []).filter((r) => {
    if (previewFilter === 'all') return true;
    return r.status === previewFilter;
  });

  const combinedResultIssues = [
    ...(importResult?.failed_rows || []),
    ...(importResult?.skipped_rows || []),
  ].sort((a, b) => a.row_number - b.row_number);

  return (
    <div
      data-testid="user-import-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-sm overflow-y-auto"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="glass-panel w-full max-w-5xl max-h-[92vh] flex flex-col rounded-3xl shadow-2xl border border-border bg-background overflow-hidden my-auto"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border p-5 bg-card/60 shrink-0">
          <div className="flex items-center gap-3 text-left">
            <div className="h-10 w-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black text-foreground">
                Import Pengguna Massal (Excel)
              </h3>
              <p className="text-[11px] text-muted-foreground font-medium">
                {step === 'upload' && 'Langkah 1/3 — Unduh template dan unggah file Excel (.xlsx / .xls)'}
                {step === 'preview' && 'Langkah 2/3 — Preview & hasil validasi sebelum konfirmasi import'}
                {step === 'result' && 'Langkah 3/3 — Ringkasan hasil import pengguna'}
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="btn-close-import-modal"
            onClick={onClose}
            disabled={isValidating || isImporting}
            className="p-2 rounded-xl hover:bg-accent text-muted-foreground hover:text-foreground transition disabled:opacity-40"
            title="Tutup"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-5 text-left">
          {/* ==================== STEP 1: UPLOAD ==================== */}
          {step === 'upload' && (
            <>
              {/* Template Download & Format Info Card */}
              <div className="rounded-2xl border border-primary/25 bg-primary/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-black text-primary">
                    <Info className="h-4 w-4 shrink-0" />
                    <span>Gunakan Template Resmi SINESA</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    Identitas login menggunakan <strong className="text-foreground">email</strong> (tanpa kolom username).
                    Kolom wajib: <code className="text-foreground font-bold">nama, email, password, role</code>;
                    kolom opsional: <code className="text-foreground font-bold">kelas</code> (untuk semua role, harus terdaftar jika diisi),
                    <code className="text-foreground font-bold"> nisn, nip</code> (bebas format/panjang digit).
                    Template sudah dilengkapi sheet <em>Petunjuk Pengisian</em> &amp; daftar kelas terdaftar.
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="btn-download-template"
                  onClick={handleDownloadTemplate}
                  disabled={isDownloadingTemplate}
                  className="shrink-0 flex items-center justify-center gap-2 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs px-4 py-3 shadow transition active:scale-95 disabled:opacity-60"
                >
                  {isDownloadingTemplate ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  Download Template (.xlsx)
                </button>
              </div>

              {/* Drag and Drop Area */}
              <div
                data-testid="import-dropzone"
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => !isValidating && fileInputRef.current?.click()}
                className={`relative rounded-3xl border-2 border-dashed p-10 text-center cursor-pointer transition-all ${
                  isDragging
                    ? 'border-primary bg-primary/10 scale-[1.01]'
                    : 'border-border hover:border-primary/60 bg-card/40 hover:bg-card/70'
                }`}
              >
                <input
                  ref={fileInputRef}
                  data-testid="input-import-file"
                  type="file"
                  accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                  className="hidden"
                  onChange={(e) => void handleFileSelected(e.target.files?.[0] || null)}
                  disabled={isValidating}
                />

                {isValidating ? (
                  <div className="flex flex-col items-center justify-center gap-3 py-4">
                    <Loader2 className="h-10 w-10 text-primary animate-spin" />
                    <div className="space-y-1">
                      <p className="text-sm font-black text-foreground">
                        Memvalidasi File Excel...
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Memeriksa format header, kelengkapan data, email duplikat, dan kelas terdaftar. Data belum disimpan ke database.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-3">
                    <div className="h-14 w-14 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
                      <Upload className="h-7 w-7" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-black text-foreground">
                        Tarik &amp; lepas file Excel di sini, atau klik untuk memilih file
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Mendukung format <strong>.xlsx</strong> dan <strong>.xls</strong> • Maksimal <strong>5 MB</strong> &amp; <strong>1.000 baris</strong>
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-muted text-[10px] font-bold text-muted-foreground mt-1">
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                      Tahap ini hanya melakukan validasi &amp; preview (belum menyimpan ke database)
                    </span>
                  </div>
                )}
              </div>

              {uploadError && (
                <div
                  data-testid="import-upload-error"
                  className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 flex items-start gap-3 text-red-600 dark:text-red-400"
                >
                  <XCircle className="h-5 w-5 shrink-0 mt-0.5" />
                  <div className="text-xs font-semibold leading-relaxed">{uploadError}</div>
                </div>
              )}
            </>
          )}

          {/* ==================== STEP 2: PREVIEW & VALIDATION ==================== */}
          {step === 'preview' && previewData && (
            <>
              {/* File info & security note */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs bg-muted/40 border border-border rounded-2xl px-4 py-2.5">
                <div className="flex items-center gap-2 font-bold text-foreground truncate">
                  <FileSpreadsheet className="h-4 w-4 text-emerald-500 shrink-0" />
                  <span className="truncate">{selectedFile?.name}</span>
                </div>
                <span className="text-[11px] text-muted-foreground font-medium">
                  🔒 Password divalidasi di server dan tidak ditampilkan pada preview/laporan.
                </span>
              </div>

              {/* 5 Summary Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3" data-testid="import-preview-summary">
                <div className="rounded-2xl border border-border bg-card/60 p-3 text-center">
                  <span className="text-[10px] font-bold uppercase text-muted-foreground block">Total Data</span>
                  <span className="text-xl font-black text-foreground" data-testid="summary-total-rows">
                    {previewData.summary.total_rows}
                  </span>
                </div>
                <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-center">
                  <span className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400 block">Data Valid</span>
                  <span className="text-xl font-black text-emerald-600 dark:text-emerald-400" data-testid="summary-valid-count">
                    {previewData.summary.valid_count}
                  </span>
                </div>
                <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-3 text-center">
                  <span className="text-[10px] font-bold uppercase text-red-600 dark:text-red-400 block">Tidak Valid</span>
                  <span className="text-xl font-black text-red-600 dark:text-red-400" data-testid="summary-invalid-count">
                    {previewData.summary.invalid_count}
                  </span>
                </div>
                <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 text-center">
                  <span className="text-[10px] font-bold uppercase text-amber-600 dark:text-amber-400 block">Email Duplikat</span>
                  <span className="text-xl font-black text-amber-600 dark:text-amber-400" data-testid="summary-duplicate-count">
                    {previewData.summary.duplicate_count}
                  </span>
                </div>
                <div className="rounded-2xl border border-primary/30 bg-primary/10 p-3 text-center col-span-2 sm:col-span-1">
                  <span className="text-[10px] font-bold uppercase text-primary block">Siap Diimport</span>
                  <span className="text-xl font-black text-primary" data-testid="summary-ready-count">
                    {previewData.summary.ready_count}
                  </span>
                </div>
              </div>

              {/* Filter Pills */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { key: 'all', label: `Semua (${previewData.summary.total_rows})` },
                      { key: 'valid', label: `Valid (${previewData.summary.valid_count})` },
                      { key: 'duplicate', label: `Duplikat (${previewData.summary.duplicate_count})` },
                      { key: 'invalid', label: `Tidak Valid (${previewData.summary.invalid_count})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setPreviewFilter(tab.key)}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                        previewFilter === tab.key
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-card border-border text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <span className="text-[10px] text-muted-foreground font-semibold">
                  Kelas terdaftar: {previewData.registered_classes.join(', ')}
                </span>
              </div>

              {/* Preview Table (NO password column!) */}
              <div className="rounded-2xl border border-border overflow-hidden">
                <div className="overflow-x-auto max-h-[340px]">
                  <table className="w-full text-left border-collapse text-xs" data-testid="import-preview-table">
                    <thead className="sticky top-0 z-10 bg-muted/95 backdrop-blur border-b border-border text-[10px] uppercase font-black text-muted-foreground">
                      <tr>
                        <th className="px-3 py-3 w-14">Baris</th>
                        <th className="px-3 py-3">Nama</th>
                        <th className="px-3 py-3">Email</th>
                        <th className="px-3 py-3">Role</th>
                        <th className="px-3 py-3">Kelas</th>
                        <th className="px-3 py-3">Status</th>
                        <th className="px-3 py-3">Keterangan Kesalahan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {filteredPreviewRows.map((row) => (
                        <tr
                          key={`${row.row_number}-${row.email}`}
                          className={
                            row.status === 'valid'
                              ? 'hover:bg-muted/20'
                              : row.status === 'duplicate'
                                ? 'bg-amber-500/5 hover:bg-amber-500/10'
                                : 'bg-red-500/5 hover:bg-red-500/10'
                          }
                        >
                          <td className="px-3 py-2.5 font-mono font-bold text-muted-foreground">
                            #{row.row_number}
                          </td>
                          <td className="px-3 py-2.5 font-bold text-foreground">{row.nama || '-'}</td>
                          <td className="px-3 py-2.5 font-medium text-foreground">{row.email || '-'}</td>
                          <td className="px-3 py-2.5">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-muted border border-border uppercase">
                              {row.role || '-'}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 font-semibold text-foreground">{row.kelas || '-'}</td>
                          <td className="px-3 py-2.5">
                            {row.status === 'valid' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                                <CheckCircle2 className="h-3 w-3" /> Valid
                              </span>
                            )}
                            {row.status === 'duplicate' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                                <AlertTriangle className="h-3 w-3" /> Duplikat
                              </span>
                            )}
                            {row.status === 'invalid' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30">
                                <XCircle className="h-3 w-3" /> Tidak Valid
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            {row.errors.length === 0 ? (
                              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                Siap diimport
                              </span>
                            ) : (
                              <div className="space-y-1">
                                {row.error_fields.length > 0 && (
                                  <div className="flex flex-wrap gap-1">
                                    {row.error_fields.map((f) => (
                                      <span
                                        key={f}
                                        className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/25"
                                      >
                                        {f}
                                      </span>
                                    ))}
                                  </div>
                                )}
                                <p className="text-[11px] text-red-600 dark:text-red-400 font-medium leading-snug">
                                  {row.errors.join(' ')}
                                </p>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                      {filteredPreviewRows.length === 0 && (
                        <tr>
                          <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground italic">
                            Tidak ada baris pada kategori filter ini.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Importing Progress Bar */}
              {isImporting && (
                <div className="rounded-2xl border border-primary/30 bg-primary/10 p-4 flex items-center gap-3">
                  <Loader2 className="h-5 w-5 text-primary animate-spin shrink-0" />
                  <div className="text-xs font-bold text-primary">
                    Menyimpan {previewData.summary.ready_count} pengguna valid &amp; melakukan hashing password aman... Mohon tunggu.
                  </div>
                </div>
              )}
            </>
          )}

          {/* ==================== STEP 3: IMPORT RESULT ==================== */}
          {step === 'result' && importResult && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3" data-testid="import-result-summary">
                <div className="rounded-2xl border border-border bg-card/60 p-4 text-center">
                  <span className="text-[10px] font-bold uppercase text-muted-foreground block">Total Baris</span>
                  <span className="text-2xl font-black text-foreground" data-testid="result-total-rows">
                    {importResult.summary.total_rows}
                  </span>
                </div>
                <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-center">
                  <span className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400 block">Berhasil</span>
                  <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400" data-testid="result-success-count">
                    {importResult.summary.success_count}
                  </span>
                </div>
                <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-center">
                  <span className="text-[10px] font-bold uppercase text-red-600 dark:text-red-400 block">Gagal</span>
                  <span className="text-2xl font-black text-red-600 dark:text-red-400" data-testid="result-failed-count">
                    {importResult.summary.failed_count}
                  </span>
                </div>
                <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-center">
                  <span className="text-[10px] font-bold uppercase text-amber-600 dark:text-amber-400 block">Dilewati (Duplikat)</span>
                  <span className="text-2xl font-black text-amber-600 dark:text-amber-400" data-testid="result-skipped-count">
                    {importResult.summary.skipped_duplicate_count}
                  </span>
                </div>
              </div>

              {combinedResultIssues.length > 0 ? (
                <div className="space-y-2">
                  <h4 className="text-xs font-black uppercase text-muted-foreground tracking-wider">
                    Daftar Data Gagal / Dilewati ({combinedResultIssues.length})
                  </h4>
                  <div className="rounded-2xl border border-border overflow-hidden">
                    <div className="overflow-x-auto max-h-[280px]">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="sticky top-0 bg-muted border-b border-border text-[10px] uppercase font-black text-muted-foreground">
                          <tr>
                            <th className="px-3 py-2.5">Baris</th>
                            <th className="px-3 py-2.5">Nama</th>
                            <th className="px-3 py-2.5">Email</th>
                            <th className="px-3 py-2.5">Status</th>
                            <th className="px-3 py-2.5">Alasan</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/70">
                          {combinedResultIssues.map((item) => (
                            <tr key={`${item.row_number}-${item.email}`}>
                              <td className="px-3 py-2 font-mono font-bold text-muted-foreground">#{item.row_number}</td>
                              <td className="px-3 py-2 font-bold text-foreground">{item.nama || '-'}</td>
                              <td className="px-3 py-2 text-foreground">{item.email || '-'}</td>
                              <td className="px-3 py-2 font-bold text-amber-600 dark:text-amber-400">{item.status}</td>
                              <td className="px-3 py-2 text-red-600 dark:text-red-400 font-medium">{item.errors.join(' ')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-center space-y-1">
                  <CheckCircle2 className="h-8 w-8 text-emerald-500 mx-auto" />
                  <p className="text-sm font-black text-emerald-600 dark:text-emerald-400">
                    Seluruh baris berhasil diimport tanpa kesalahan!
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Pengguna kini dapat langsung masuk menggunakan email dan password awal masing-masing.
                  </p>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="border-t border-border p-4 bg-card/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
          {step === 'upload' && (
            <>
              <span className="text-[11px] text-muted-foreground font-medium">
                Hanya Administrator yang dapat menjalankan import pengguna.
              </span>
              <button
                type="button"
                onClick={onClose}
                disabled={isValidating}
                className="px-5 py-2.5 rounded-2xl border border-border bg-card hover:bg-accent text-xs font-bold transition"
              >
                Batal
              </button>
            </>
          )}

          {step === 'preview' && previewData && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  disabled={isDownloadingTemplate || isImporting}
                  className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl border border-border bg-card hover:bg-accent text-xs font-bold transition disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Template
                </button>
                <button
                  type="button"
                  data-testid="btn-reupload-excel"
                  onClick={handleResetToUpload}
                  disabled={isImporting}
                  className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl border border-border bg-card hover:bg-accent text-xs font-bold transition disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Upload Ulang
                </button>
                <button
                  type="button"
                  data-testid="btn-download-validation-report"
                  onClick={handleDownloadValidationReport}
                  disabled={isDownloadingReport || isImporting}
                  className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl border border-primary/30 bg-primary/10 text-primary hover:bg-primary/20 text-xs font-bold transition disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Laporan Validasi
                </button>
              </div>

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isImporting}
                  className="px-4 py-2.5 rounded-2xl border border-border bg-card hover:bg-accent text-xs font-bold transition disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  data-testid="btn-confirm-import"
                  onClick={handleConfirmImport}
                  disabled={isImporting || previewData.summary.ready_count <= 0}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-600 text-yellow-950 font-black text-xs shadow-lg shadow-amber-500/15 transition active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isImporting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  Konfirmasi Import ({previewData.summary.ready_count})
                </button>
              </div>
            </>
          )}

          {step === 'result' && importResult && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="btn-download-import-report"
                  onClick={handleDownloadImportReport}
                  disabled={isDownloadingReport}
                  className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow transition disabled:opacity-50"
                >
                  {isDownloadingReport ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  Download Laporan Hasil Import (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={handleResetToUpload}
                  className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl border border-border bg-card hover:bg-accent text-xs font-bold transition"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Import File Lain
                </button>
              </div>
              <button
                type="button"
                data-testid="btn-finish-import"
                onClick={onClose}
                className="px-5 py-2.5 rounded-2xl bg-primary text-primary-foreground font-black text-xs shadow transition"
              >
                Selesai &amp; Tutup
              </button>
            </>
          )}
        </div>
      </motion.div>
    </div>
  );
};
