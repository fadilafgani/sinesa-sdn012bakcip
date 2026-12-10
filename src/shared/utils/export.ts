import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { apiClient } from '@/core/api-client';

/**
 * Prefix leading formula characters (=, +, -, @, tab, CR) with single quote to prevent formula injection.
 */
export function neutralizeFormula(val: string): string {
  if (!val) return '';
  const first = val[0];
  if (first === '=' || first === '+' || first === '-' || first === '@' || first === '\t' || first === '\r') {
    return `'${val}`;
  }
  return val;
}

function escapeHtml(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Trigger a browser file download from a Blob and revoke the object URL afterwards.
 */
export function triggerBrowserBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/**
 * Fetch a binary blob with Bearer auth + HttpOnly refresh fallback on 401.
 */
export async function fetchAuthenticatedBlob(
  url: string,
  init: RequestInit = {},
  isRetry = false
): Promise<{ ok: boolean; blob?: Blob; error?: string }> {
  const headers = new Headers(init.headers);
  const token = apiClient.getAccessToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(url, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && !isRetry) {
    const newToken = await apiClient.refreshTokens();
    if (newToken) {
      return fetchAuthenticatedBlob(url, init, true);
    }
    return { ok: false, error: 'Sesi telah berakhir. Silakan masuk kembali.' };
  }

  if (!res.ok) {
    let message = `Gagal mengunduh file (HTTP ${res.status}).`;
    try {
      const json = await res.json();
      if (json?.error) message = String(json.error);
    } catch {
      // Ignore non-JSON error body
    }
    return { ok: false, error: message };
  }

  const blob = await res.blob();
  return { ok: true, blob };
}

/**
 * Exports tabular data to a CSV file.
 */
export const exportToCSV = (filename: string, headers: string[], rows: string[][]) => {
  const formatCsvCell = (val: string) => {
    const safe = neutralizeFormula(val ? val.toString() : '').replace(/"/g, '""');
    return `"${safe}"`;
  };

  const csvContent = [
    headers.map(formatCsvCell).join(','),
    ...rows.map(row => row.map(formatCsvCell).join(','))
  ].join('\n');

  // Support Indonesian characters using BOM
  const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' });
  triggerBrowserBlobDownload(blob, `${filename}.csv`);
};

/**
 * Exports tabular data to an Excel (XLS) file with gridlines.
 */
export const exportToExcel = (filename: string, headers: string[], rows: string[][]) => {
  const formatHtmlCell = (val: string) => escapeHtml(neutralizeFormula(val ? val.toString() : ''));
  const tableHeader = `<tr>${headers.map(h => `<th style="background-color: #1e40af; color: #ffffff; border: 1px solid #cbd5e1; padding: 8px; font-weight: bold;">${formatHtmlCell(h)}</th>`).join('')}</tr>`;
  const tableRows = rows.map(row =>
    `<tr>${row.map(cell => `<td style="border: 1px solid #cbd5e1; padding: 6px;">${formatHtmlCell(cell)}</td>`).join('')}</tr>`
  ).join('');

  const html = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta http-equiv="content-type" content="application/vnd.ms-excel; charset=UTF-8">
        <!--[if gte mso 9]>
        <xml>
          <x:ExcelWorkbook>
            <x:ExcelWorksheets>
              <x:ExcelWorksheet>
                <x:Name>Analisis Kuis</x:Name>
                <x:WorksheetOptions>
                  <x:DisplayGridlines/>
                </x:WorksheetOptions>
              </x:ExcelWorksheet>
            </x:ExcelWorksheets>
          </x:ExcelWorkbook>
        </xml>
        <![endif]-->
      </head>
      <body style="font-family: sans-serif;">
        <table style="border-collapse: collapse;">
          <thead>${tableHeader}</thead>
          <tbody>${tableRows}</tbody>
        </table>
      </body>
    </html>
  `;

  const blob = new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  triggerBrowserBlobDownload(blob, `${filename}.xls`);
};

/**
 * Exports tabular data to a PDF report.
 */
export const exportToPDF = (
  filename: string,
  title: string,
  headers: string[],
  rows: string[][],
  subtitle?: string
) => {
  const orientation = headers.length > 7 ? 'landscape' : 'portrait';
  const doc = new jsPDF({ orientation });

  // Set main title styling
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(30, 64, 175); // Brand Blue (#1e40af)
  doc.text(title, 14, 18);

  let nextY = 25;
  if (subtitle) {
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(51, 65, 85); // Slate 700
    doc.text(subtitle, 14, nextY);
    nextY += 6;
  }

  // Set generation timestamp
  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139); // Slate 500
  const printedDate = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
  doc.text(`Dihasilkan oleh SINESA pada: ${printedDate}`, 14, nextY);

  autoTable(doc, {
    startY: nextY + 6,
    head: [headers],
    body: rows,
    theme: 'grid',
    headStyles: {
      fillColor: [30, 64, 175],
      textColor: [255, 255, 255],
      fontStyle: 'bold'
    },
    styles: {
      font: 'Helvetica',
      fontSize: 8.5,
      cellPadding: 2.5
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252] // Slate 50
    },
    margin: { top: 20 }
  });

  doc.save(`${filename}.pdf`);
};
