<?php
/**
 * SINESA Pure-PHP Excel (.xlsx / .xls) Reader & Multi-Sheet .xlsx Writer
 * Zero external dependencies — uses PHP 8.1 native ZipArchive + SimpleXML + BIFF8 OLE2 parser.
 *
 * Security hardening:
 * - Magic-byte format verification (rejects misnamed non-Excel files)
 * - Zip-bomb protection (uncompressed size & entry count ceilings)
 * - XXE-safe XML parsing (LIBXML_NONET)
 * - Formula injection neutralization on all exported cells (=, +, -, @, \t, \r)
 */

declare(strict_types=1);

const EXCEL_MAX_FILE_BYTES = 5 * 1024 * 1024;      // 5 MB max upload
const EXCEL_MAX_UNCOMPRESSED_BYTES = 20 * 1024 * 1024; // 20 MB zip-bomb ceiling
const EXCEL_MAX_ZIP_ENTRIES = 200;

/**
 * Neutralize Excel / CSV formula injection on exported strings.
 * Cells starting with =, +, -, @, tab, or CR are prefixed with a single quote.
 */
function sanitize_excel_formula(string $value): string {
    if ($value === '') {
        return '';
    }
    $first = $value[0];
    if ($first === '=' || $first === '+' || $first === '-' || $first === '@' || $first === "\t" || $first === "\r") {
        return "'" . $value;
    }
    return $value;
}

/**
 * Detect actual Excel binary signature via magic bytes.
 * Returns 'xlsx', 'xls', or 'invalid'.
 */
function detect_excel_format(string $filePath): string {
    if (!is_file($filePath) || !is_readable($filePath)) {
        return 'invalid';
    }
    $fh = @fopen($filePath, 'rb');
    if (!$fh) {
        return 'invalid';
    }
    $header = fread($fh, 8);
    fclose($fh);

    if ($header === false || strlen($header) < 4) {
        return 'invalid';
    }
    // OOXML .xlsx is a ZIP archive starting with PK\x03\x04
    if (substr($header, 0, 4) === "PK\x03\x04") {
        return 'xlsx';
    }
    // Legacy .xls (BIFF8) is an OLE2 Compound File starting with D0 CF 11 E0 A1 B1 1A E1
    if (strlen($header) >= 8 && $header === "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1") {
        return 'xls';
    }
    return 'invalid';
}

/**
 * Convert Excel column letters (A, B, ..., Z, AA, ...) to 0-based integer index.
 */
function excel_col_to_index(string $letters): int {
    $letters = strtoupper($letters);
    $index = 0;
    $len = strlen($letters);
    for ($i = 0; $i < $len; $i++) {
        $index = $index * 26 + (ord($letters[$i]) - ord('A') + 1);
    }
    return $index - 1;
}

/**
 * Convert 0-based column index to Excel column letters (0 -> A, 25 -> Z, 26 -> AA).
 */
function excel_index_to_col(int $index): string {
    $col = '';
    $n = $index + 1;
    while ($n > 0) {
        $rem = ($n - 1) % 26;
        $col = chr(ord('A') + $rem) . $col;
        $n = intdiv($n - 1, 26);
    }
    return $col;
}

/**
 * Format numeric cell cleanly without unwanted floating noise or scientific notation for IDs.
 */
function normalize_excel_number(string $raw): string {
    $trimmed = trim($raw);
    if ($trimmed === '') {
        return '';
    }
    if (is_numeric($trimmed)) {
        $floatVal = (float)$trimmed;
        if (floor($floatVal) == $floatVal && abs($floatVal) < 1e15) {
            return number_format($floatVal, 0, '', '');
        }
        return rtrim(rtrim(sprintf('%.10F', $floatVal), '0'), '.');
    }
    return $trimmed;
}

/**
 * Unified Excel reader dispatching .xlsx or .xls after magic-byte validation.
 * Returns array<int, array<int, string>> keyed by 1-based Excel row number.
 *
 * @throws RuntimeException on corrupt or unsupported files
 */
function read_excel_file(string $filePath, string $originalExtension = '', int $maxRows = 1200): array {
    $format = detect_excel_format($filePath);
    if ($format === 'invalid') {
        throw new RuntimeException('File rusak atau bukan dokumen Excel (.xlsx / .xls) yang valid.');
    }

    $ext = strtolower($originalExtension);
    if ($ext !== '' && !in_array($ext, ['xlsx', 'xls'], true)) {
        throw new RuntimeException('Format file tidak didukung. Gunakan file Excel (.xlsx atau .xls).');
    }

    if ($format === 'xlsx') {
        return read_xlsx_rows($filePath, $maxRows);
    }
    return read_xls_rows($filePath, $maxRows);
}

/**
 * Read first worksheet from OOXML .xlsx file safely using ZipArchive + SimpleXML.
 * @return array<int, array<int, string>>
 */
function read_xlsx_rows(string $filePath, int $maxRows = 1200): array {
    if (!class_exists('ZipArchive')) {
        throw new RuntimeException('Ekstensi PHP ZipArchive tidak tersedia pada server.');
    }

    $zip = new ZipArchive();
    $opened = $zip->open($filePath);
    if ($opened !== true) {
        throw new RuntimeException('File .xlsx rusak atau tidak dapat dibuka.');
    }

    try {
        // Zip-bomb protection
        if ($zip->numFiles <= 0 || $zip->numFiles > EXCEL_MAX_ZIP_ENTRIES) {
            throw new RuntimeException('Struktur file Excel tidak valid atau melebihi batas aman.');
        }
        $totalUncompressed = 0;
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $stat = $zip->statIndex($i);
            if ($stat && isset($stat['size'])) {
                $totalUncompressed += (int)$stat['size'];
                if ($totalUncompressed > EXCEL_MAX_UNCOMPRESSED_BYTES) {
                    throw new RuntimeException('Ukuran konten file Excel melebihi batas keamanan sistem.');
                }
            }
        }

        $prevErrors = libxml_use_internal_errors(true);

        // 1. Parse sharedStrings.xml if present
        $sharedStrings = [];
        $ssXmlRaw = $zip->getFromName('xl/sharedStrings.xml');
        if ($ssXmlRaw !== false) {
            $ssXml = simplexml_load_string($ssXmlRaw, 'SimpleXMLElement', LIBXML_NONET | LIBXML_NOCDATA);
            if ($ssXml !== false) {
                $ssXml->registerXPathNamespace('s', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main');
                foreach ($ssXml->si as $si) {
                    if (isset($si->t)) {
                        $sharedStrings[] = (string)$si->t;
                    } else {
                        $text = '';
                        foreach ($si->r as $run) {
                            $text .= (string)($run->t ?? '');
                        }
                        $sharedStrings[] = $text;
                    }
                }
            }
        }

        // 2. Locate first worksheet path via workbook.xml + rels
        $sheetPath = 'xl/worksheets/sheet1.xml';
        $wbXmlRaw = $zip->getFromName('xl/workbook.xml');
        $relsXmlRaw = $zip->getFromName('xl/_rels/workbook.xml.rels');

        if ($wbXmlRaw !== false && $relsXmlRaw !== false) {
            $wbXml = simplexml_load_string($wbXmlRaw, 'SimpleXMLElement', LIBXML_NONET | LIBXML_NOCDATA);
            $relsXml = simplexml_load_string($relsXmlRaw, 'SimpleXMLElement', LIBXML_NONET | LIBXML_NOCDATA);
            if ($wbXml !== false && $relsXml !== false && isset($wbXml->sheets->sheet[0])) {
                $firstSheet = $wbXml->sheets->sheet[0];
                $rAttrs = $firstSheet->attributes('http://schemas.openxmlformats.org/officeDocument/2006/relationships');
                $rid = isset($rAttrs['id']) ? (string)$rAttrs['id'] : '';
                if ($rid !== '') {
                    foreach ($relsXml->Relationship as $rel) {
                        if ((string)$rel['Id'] === $rid) {
                            $target = ltrim((string)$rel['Target'], '/');
                            if (strpos($target, 'xl/') !== 0) {
                                $target = 'xl/' . ltrim($target, '/');
                            }
                            if ($zip->locateName($target) !== false) {
                                $sheetPath = $target;
                            }
                            break;
                        }
                    }
                }
            }
        }

        $sheetRaw = $zip->getFromName($sheetPath);
        if ($sheetRaw === false) {
            libxml_clear_errors();
            libxml_use_internal_errors($prevErrors);
            throw new RuntimeException('File .xlsx tidak memiliki lembar kerja (worksheet) yang valid.');
        }

        $sheetXml = simplexml_load_string($sheetRaw, 'SimpleXMLElement', LIBXML_NONET | LIBXML_NOCDATA);
        if ($sheetXml === false || !isset($sheetXml->sheetData)) {
            libxml_clear_errors();
            libxml_use_internal_errors($prevErrors);
            throw new RuntimeException('Format XML lembar kerja .xlsx rusak atau tidak dapat dibaca.');
        }

        $rows = [];
        $parsedCount = 0;

        foreach ($sheetXml->sheetData->row as $rowEl) {
            $parsedCount++;
            if ($parsedCount > $maxRows + 5) {
                throw new RuntimeException("Jumlah baris melebihi batas maksimum {$maxRows} baris per unggahan.");
            }

            $rowNum = isset($rowEl['r']) ? (int)$rowEl['r'] : $parsedCount;
            $rowValues = [];
            $colFallback = 0;
            $hasAnyNonEmpty = false;

            foreach ($rowEl->c as $cell) {
                $ref = isset($cell['r']) ? (string)$cell['r'] : '';
                if ($ref !== '' && preg_match('/^([A-Z]+)\d+$/i', $ref, $m)) {
                    $colIdx = excel_col_to_index($m[1]);
                    $colFallback = $colIdx + 1;
                } else {
                    $colIdx = $colFallback++;
                }

                $type = isset($cell['t']) ? (string)$cell['t'] : '';
                $val = '';

                if ($type === 's') {
                    $ssIdx = (int)($cell->v ?? -1);
                    $val = $sharedStrings[$ssIdx] ?? '';
                } elseif ($type === 'inlineStr') {
                    if (isset($cell->is->t)) {
                        $val = (string)$cell->is->t;
                    } elseif (isset($cell->is->r)) {
                        foreach ($cell->is->r as $run) {
                            $val .= (string)($run->t ?? '');
                        }
                    }
                } elseif ($type === 'str') {
                    $val = (string)($cell->v ?? '');
                } elseif ($type === 'b') {
                    $val = ((string)($cell->v ?? '0')) === '1' ? 'TRUE' : 'FALSE';
                } elseif ($type === 'e') {
                    $val = '';
                } else {
                    $val = normalize_excel_number((string)($cell->v ?? ''));
                }

                $val = trim($val);
                if ($val !== '') {
                    $hasAnyNonEmpty = true;
                }
                $rowValues[$colIdx] = $val;
            }

            if ($hasAnyNonEmpty) {
                $maxCol = max(array_keys($rowValues));
                $dense = [];
                for ($c = 0; $c <= $maxCol; $c++) {
                    $dense[$c] = $rowValues[$c] ?? '';
                }
                $rows[$rowNum] = $dense;
            }
        }

        libxml_clear_errors();
        libxml_use_internal_errors($prevErrors);

        return $rows;
    } finally {
        $zip->close();
    }
}

/**
 * Pure-PHP BIFF8 (.xls OLE2 Compound Document) reader for Sheet 1.
 * Supports SST/CONTINUE strings, LABELSST, LABEL, NUMBER, RK, MULRK, BOOLERR.
 * @return array<int, array<int, string>>
 */
function read_xls_rows(string $filePath, int $maxRows = 1200): array {
    $data = @file_get_contents($filePath);
    if ($data === false || strlen($data) < 512) {
        throw new RuntimeException('File .xls rusak atau terlalu kecil.');
    }
    if (substr($data, 0, 8) !== "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1") {
        throw new RuntimeException('File .xls bukan dokumen Excel BIFF8 yang valid.');
    }

    $sectorShift = unpack('v', substr($data, 30, 2))[1];
    $miniShift   = unpack('v', substr($data, 32, 2))[1];
    $sectorSize  = 1 << $sectorShift;
    $miniSize    = 1 << $miniShift;
    if ($sectorSize < 512 || $sectorSize > 4096) {
        throw new RuntimeException('Header OLE2 file .xls rusak.');
    }

    $dirStart       = unpack('V', substr($data, 48, 4))[1];
    $miniCutoff     = unpack('V', substr($data, 56, 4))[1];
    $miniFatStart   = unpack('V', substr($data, 60, 4))[1];
    $difatStart     = unpack('V', substr($data, 68, 4))[1];
    $numDifat       = unpack('V', substr($data, 72, 4))[1];

    $readSector = function (int $secId) use ($data, $sectorSize): string {
        $offset = ($secId + 1) * $sectorSize;
        if ($offset < 0 || $offset + $sectorSize > strlen($data)) {
            return '';
        }
        return substr($data, $offset, $sectorSize);
    };

    // Build FAT sector list from DIFAT header (109 entries at offset 76) + DIFAT chain
    $fatSectorIds = [];
    for ($i = 0; $i < 109; $i++) {
        $sid = unpack('V', substr($data, 76 + $i * 4, 4))[1];
        if ($sid < 0xFFFFFFFC) {
            $fatSectorIds[] = $sid;
        }
    }
    $curDifat = $difatStart;
    $difatGuard = 0;
    while ($curDifat < 0xFFFFFFFC && $difatGuard < $numDifat && $difatGuard < 100) {
        $sec = $readSector($curDifat);
        if (strlen($sec) < $sectorSize) {
            break;
        }
        $entriesPerSec = intdiv($sectorSize, 4) - 1;
        for ($i = 0; $i < $entriesPerSec; $i++) {
            $sid = unpack('V', substr($sec, $i * 4, 4))[1];
            if ($sid < 0xFFFFFFFC) {
                $fatSectorIds[] = $sid;
            }
        }
        $curDifat = unpack('V', substr($sec, $entriesPerSec * 4, 4))[1];
        $difatGuard++;
    }

    // Build FAT array
    $fat = [];
    foreach ($fatSectorIds as $fsid) {
        $sec = $readSector($fsid);
        $cnt = intdiv(strlen($sec), 4);
        for ($i = 0; $i < $cnt; $i++) {
            $fat[] = unpack('V', substr($sec, $i * 4, 4))[1];
        }
    }

    $readStream = function (int $startSec, int $length = -1) use ($fat, $readSector): string {
        $out = '';
        $sec = $startSec;
        $visited = 0;
        $maxHops = max(count($fat) + 1, 20000);
        while ($sec < 0xFFFFFFFC && $visited < $maxHops) {
            $chunk = $readSector($sec);
            if ($chunk === '') {
                break;
            }
            $out .= $chunk;
            if ($length >= 0 && strlen($out) >= $length) {
                return substr($out, 0, $length);
            }
            if (!isset($fat[$sec])) {
                break;
            }
            $sec = $fat[$sec];
            $visited++;
        }
        return $length >= 0 ? substr($out, 0, $length) : $out;
    };

    // Read Directory stream & locate Workbook / Book entry + Root Entry
    $dirStream = $readStream($dirStart);
    $entryCount = intdiv(strlen($dirStream), 128);
    $wbEntry = null;
    $rootEntry = null;

    for ($i = 0; $i < $entryCount; $i++) {
        $entry = substr($dirStream, $i * 128, 128);
        $nameLen = unpack('v', substr($entry, 64, 2))[1];
        $objType = ord($entry[66]);
        if ($objType === 0 || $nameLen < 2 || $nameLen > 64) {
            continue;
        }
        $rawName = substr($entry, 0, max(0, $nameLen - 2));
        $name = function_exists('mb_convert_encoding')
            ? mb_convert_encoding($rawName, 'UTF-8', 'UTF-16LE')
            : preg_replace('/\x00/', '', $rawName);
        $startSec = unpack('V', substr($entry, 116, 4))[1];
        $streamSize = unpack('V', substr($entry, 120, 4))[1];

        if ($objType === 5 && $rootEntry === null) {
            $rootEntry = ['start' => $startSec, 'size' => $streamSize];
        }
        if ($objType === 2 && in_array(strtolower($name), ['workbook', 'book'], true)) {
            $wbEntry = ['start' => $startSec, 'size' => $streamSize];
        }
    }

    if ($wbEntry === null || $wbEntry['size'] <= 0) {
        throw new RuntimeException('File .xls tidak memiliki stream Workbook yang valid.');
    }

    // Extract Workbook bytes (mini-stream or regular stream)
    if ($wbEntry['size'] < $miniCutoff && $rootEntry !== null && $miniFatStart < 0xFFFFFFFC) {
        $miniFatRaw = $readStream($miniFatStart);
        $miniFat = [];
        $mfCnt = intdiv(strlen($miniFatRaw), 4);
        for ($i = 0; $i < $mfCnt; $i++) {
            $miniFat[] = unpack('V', substr($miniFatRaw, $i * 4, 4))[1];
        }
        $miniContainer = $readStream($rootEntry['start'], $rootEntry['size']);
        $wbBytes = '';
        $msec = $wbEntry['start'];
        $hops = 0;
        while ($msec < 0xFFFFFFFC && $hops < 50000 && strlen($wbBytes) < $wbEntry['size']) {
            $wbBytes .= substr($miniContainer, $msec * $miniSize, $miniSize);
            if (!isset($miniFat[$msec])) {
                break;
            }
            $msec = $miniFat[$msec];
            $hops++;
        }
        $wbBytes = substr($wbBytes, 0, $wbEntry['size']);
    } else {
        $wbBytes = $readStream($wbEntry['start'], $wbEntry['size']);
    }

    if (strlen($wbBytes) < 16) {
        throw new RuntimeException('Stream Workbook .xls rusak atau kosong.');
    }

    // Parse BIFF8 records
    $decodeRk = function (int $rk): string {
        $isMulti = ($rk & 0x01) !== 0;
        $isInt   = ($rk & 0x02) !== 0;
        if ($isInt) {
            // Signed 30-bit integer
            $val = $rk >> 2;
            if ($rk & 0x80000000) {
                $val -= (1 << 30);
            }
            $num = (float)$val;
        } else {
            $hi = $rk & 0xFFFFFFFC;
            $packed = pack('VV', 0, $hi);
            $num = unpack('d', $packed)[1];
        }
        if ($isMulti) {
            $num /= 100.0;
        }
        return normalize_excel_number((string)$num);
    };

    $sst = [];
    $rows = [];
    $pos = 0;
    $len = strlen($wbBytes);
    $sheetIndex = 0;
    $inFirstSheet = false;

    while ($pos + 4 <= $len) {
        $recType = unpack('v', substr($wbBytes, $pos, 2))[1];
        $recLen  = unpack('v', substr($wbBytes, $pos + 2, 2))[1];
        $recData = substr($wbBytes, $pos + 4, $recLen);
        $pos += 4 + $recLen;

        // SST (0x00FC) + optional CONTINUE (0x003C)
        if ($recType === 0x00FC && strlen($recData) >= 8) {
            $chunks = [$recData];
            while ($pos + 4 <= $len) {
                $nextType = unpack('v', substr($wbBytes, $pos, 2))[1];
                if ($nextType !== 0x003C) {
                    break;
                }
                $nextLen = unpack('v', substr($wbBytes, $pos + 2, 2))[1];
                $chunks[] = substr($wbBytes, $pos + 4, $nextLen);
                $pos += 4 + $nextLen;
            }
            $uniqueCount = unpack('V', substr($chunks[0], 4, 4))[1];
            $cIdx = 0;
            $cPos = 8;

            $readBytesFromChunks = function (int $n) use (&$chunks, &$cIdx, &$cPos): string {
                $res = '';
                while ($n > 0 && $cIdx < count($chunks)) {
                    $avail = strlen($chunks[$cIdx]) - $cPos;
                    if ($avail <= 0) {
                        $cIdx++;
                        $cPos = 0;
                        continue;
                    }
                    $take = min($n, $avail);
                    $res .= substr($chunks[$cIdx], $cPos, $take);
                    $cPos += $take;
                    $n -= $take;
                }
                return $res;
            };

            for ($s = 0; $s < $uniqueCount && $cIdx < count($chunks); $s++) {
                $hdr = $readBytesFromChunks(3);
                if (strlen($hdr) < 3) {
                    break;
                }
                $charCount = unpack('v', substr($hdr, 0, 2))[1];
                $flags = ord($hdr[2]);
                $isUtf16 = ($flags & 0x01) !== 0;
                $hasPhonetic = ($flags & 0x04) !== 0;
                $hasRich = ($flags & 0x08) !== 0;

                $richRuns = $hasRich ? unpack('v', $readBytesFromChunks(2) ?: "\x00\x00")[1] : 0;
                $extLen   = $hasPhonetic ? unpack('V', $readBytesFromChunks(4) ?: "\x00\x00\x00\x00")[1] : 0;

                $strOut = '';
                $charsLeft = $charCount;
                while ($charsLeft > 0 && $cIdx < count($chunks)) {
                    $avail = strlen($chunks[$cIdx]) - $cPos;
                    if ($avail <= 0) {
                        $cIdx++;
                        $cPos = 0;
                        if ($cIdx >= count($chunks)) {
                            break;
                        }
                        // CONTINUE record begins with 1-byte compression flag
                        $contFlag = ord($chunks[$cIdx][0]);
                        $isUtf16 = ($contFlag & 0x01) !== 0;
                        $cPos = 1;
                        $avail = strlen($chunks[$cIdx]) - 1;
                    }
                    $bytesPerChar = $isUtf16 ? 2 : 1;
                    $takeChars = min($charsLeft, intdiv($avail, $bytesPerChar));
                    if ($takeChars <= 0) {
                        break;
                    }
                    $slice = substr($chunks[$cIdx], $cPos, $takeChars * $bytesPerChar);
                    $cPos += $takeChars * $bytesPerChar;
                    $charsLeft -= $takeChars;

                    if ($isUtf16) {
                        $strOut .= function_exists('mb_convert_encoding')
                            ? mb_convert_encoding($slice, 'UTF-8', 'UTF-16LE')
                            : preg_replace('/\x00/', '', $slice);
                    } else {
                        $strOut .= function_exists('mb_convert_encoding')
                            ? mb_convert_encoding($slice, 'UTF-8', 'Windows-1252')
                            : $slice;
                    }
                }

                if ($richRuns > 0) {
                    $readBytesFromChunks($richRuns * 4);
                }
                if ($extLen > 0) {
                    $readBytesFromChunks($extLen);
                }
                $sst[] = $strOut;
            }
            continue;
        }

        // BOF (0x0809): detect worksheet start (type 0x0010)
        if ($recType === 0x0809 && strlen($recData) >= 4) {
            $subType = unpack('v', substr($recData, 2, 2))[1];
            if ($subType === 0x0010) {
                $sheetIndex++;
                $inFirstSheet = ($sheetIndex === 1);
            }
            continue;
        }

        // EOF (0x000A): end of first worksheet
        if ($recType === 0x000A && $inFirstSheet) {
            break;
        }

        if (!$inFirstSheet) {
            continue;
        }

        // LABELSST (0x00FD)
        if ($recType === 0x00FD && strlen($recData) >= 10) {
            $r = unpack('v', substr($recData, 0, 2))[1] + 1;
            $c = unpack('v', substr($recData, 2, 2))[1];
            $idx = unpack('V', substr($recData, 6, 4))[1];
            if ($r <= $maxRows + 5) {
                $rows[$r][$c] = trim($sst[$idx] ?? '');
            }
        }
        // LABEL (0x0204)
        elseif ($recType === 0x0204 && strlen($recData) >= 9) {
            $r = unpack('v', substr($recData, 0, 2))[1] + 1;
            $c = unpack('v', substr($recData, 2, 2))[1];
            $sLen = unpack('v', substr($recData, 6, 2))[1];
            $isUtf16 = (ord($recData[8]) & 0x01) !== 0;
            $raw = substr($recData, 9, $isUtf16 ? $sLen * 2 : $sLen);
            $val = $isUtf16
                ? mb_convert_encoding($raw, 'UTF-8', 'UTF-16LE')
                : mb_convert_encoding($raw, 'UTF-8', 'Windows-1252');
            if ($r <= $maxRows + 5) {
                $rows[$r][$c] = trim($val);
            }
        }
        // NUMBER (0x0203)
        elseif ($recType === 0x0203 && strlen($recData) >= 14) {
            $r = unpack('v', substr($recData, 0, 2))[1] + 1;
            $c = unpack('v', substr($recData, 2, 2))[1];
            $num = unpack('d', substr($recData, 6, 8))[1];
            if ($r <= $maxRows + 5) {
                $rows[$r][$c] = normalize_excel_number((string)$num);
            }
        }
        // RK (0x027E)
        elseif ($recType === 0x027E && strlen($recData) >= 10) {
            $r = unpack('v', substr($recData, 0, 2))[1] + 1;
            $c = unpack('v', substr($recData, 2, 2))[1];
            $rk = unpack('V', substr($recData, 6, 4))[1];
            if ($r <= $maxRows + 5) {
                $rows[$r][$c] = $decodeRk($rk);
            }
        }
        // MULRK (0x00BD)
        elseif ($recType === 0x00BD && strlen($recData) >= 10) {
            $r = unpack('v', substr($recData, 0, 2))[1] + 1;
            $cFirst = unpack('v', substr($recData, 2, 2))[1];
            $cLast  = unpack('v', substr($recData, strlen($recData) - 2, 2))[1];
            $off = 4;
            for ($c = $cFirst; $c <= $cLast && $off + 6 <= strlen($recData) - 2; $c++) {
                $rk = unpack('V', substr($recData, $off + 2, 4))[1];
                if ($r <= $maxRows + 5) {
                    $rows[$r][$c] = $decodeRk($rk);
                }
                $off += 6;
            }
        }
    }

    if (count($rows) > $maxRows + 5) {
        throw new RuntimeException("Jumlah baris melebihi batas maksimum {$maxRows} baris per unggahan.");
    }

    ksort($rows);
    $cleanRows = [];
    foreach ($rows as $rowNum => $cols) {
        $hasVal = false;
        foreach ($cols as $v) {
            if ($v !== '') {
                $hasVal = true;
                break;
            }
        }
        if ($hasVal) {
            $maxCol = max(array_keys($cols));
            $dense = [];
            for ($c = 0; $c <= $maxCol; $c++) {
                $dense[$c] = $cols[$c] ?? '';
            }
            $cleanRows[$rowNum] = $dense;
        }
    }
    return $cleanRows;
}

/**
 * Build a standards-compliant multi-sheet .xlsx binary string.
 *
 * Each sheet item:
 * [
 *   'name'   => 'Sheet Name',
 *   'rows'   => [ ['col1', 'col2'], ... ],
 *   'widths' => [20, 30, ...], // optional
 *   'sanitize_formulas' => true // default true
 * ]
 */
function build_xlsx_binary(array $sheets): string {
    if (!class_exists('ZipArchive')) {
        throw new RuntimeException('Ekstensi PHP ZipArchive tidak tersedia untuk membuat file Excel.');
    }

    $tmpPath = tempnam(sys_get_temp_dir(), 'sinesa_xlsx_');
    if ($tmpPath === false) {
        throw new RuntimeException('Gagal membuat berkas sementara untuk ekspor Excel.');
    }

    $zip = new ZipArchive();
    if ($zip->open($tmpPath, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
        @unlink($tmpPath);
        throw new RuntimeException('Gagal menginisialisasi arsip Excel.');
    }

    try {
        $xmlEsc = static function (string $s): string {
            return htmlspecialchars($s, ENT_XML1 | ENT_QUOTES, 'UTF-8');
        };

        $sheetOverrides = '';
        $wbSheetsXml = '';
        $wbRelsXml = '';

        foreach ($sheets as $idx => $sheet) {
            $num = $idx + 1;
            $rawName = (string)($sheet['name'] ?? "Sheet{$num}");
            // Excel sheet names max 31 chars and cannot contain : \ / ? * [ ]
            $safeName = mb_substr(preg_replace('/[:\\\\\/\?\*\[\]]/', '', $rawName) ?: "Sheet{$num}", 0, 31);
            $sanitize = ($sheet['sanitize_formulas'] ?? true) !== false;
            $rowsData = $sheet['rows'] ?? [];
            $widths   = $sheet['widths'] ?? [];

            $sheetOverrides .= "<Override PartName=\"/xl/worksheets/sheet{$num}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>";
            $wbSheetsXml .= "<sheet name=\"" . $xmlEsc($safeName) . "\" sheetId=\"{$num}\" r:id=\"rId{$num}\"/>";
            $wbRelsXml .= "<Relationship Id=\"rId{$num}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet{$num}.xml\"/>";

            // Columns width XML
            $colsXml = '';
            if (!empty($widths)) {
                $colsXml = '<cols>';
                foreach ($widths as $cIdx => $w) {
                    $cNum = $cIdx + 1;
                    $wVal = max(8, (int)$w);
                    $colsXml .= "<col min=\"{$cNum}\" max=\"{$cNum}\" width=\"{$wVal}\" customWidth=\"1\"/>";
                }
                $colsXml .= '</cols>';
            }

            // Rows XML (inline strings with text format s="2" for data, bold shaded s="1" for header row 1)
            $rowsXml = '';
            foreach ($rowsData as $rIdx => $rowCells) {
                $rNum = $rIdx + 1;
                $styleId = ($rNum === 1) ? 1 : 2;
                $rowsXml .= "<row r=\"{$rNum}\">";
                foreach (array_values($rowCells) as $cIdx => $cellVal) {
                    $strVal = (string)($cellVal ?? '');
                    if ($sanitize) {
                        $strVal = sanitize_excel_formula($strVal);
                    }
                    $ref = excel_index_to_col($cIdx) . $rNum;
                    $rowsXml .= "<c r=\"{$ref}\" t=\"inlineStr\" s=\"{$styleId}\"><is><t xml:space=\"preserve\">" . $xmlEsc($strVal) . "</t></is></c>";
                }
                $rowsXml .= '</row>';
            }

            $sheetXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                . '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                . $colsXml
                . '<sheetData>' . $rowsXml . '</sheetData>'
                . '</worksheet>';

            $zip->addFromString("xl/worksheets/sheet{$num}.xml", $sheetXml);
        }

        $stylesRid = count($sheets) + 1;
        $wbRelsXml .= "<Relationship Id=\"rId{$stylesRid}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/>";

        $contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            . '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            . '<Default Extension="xml" ContentType="application/xml"/>'
            . '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            . '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            . $sheetOverrides
            . '</Types>';

        $rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            . '</Relationships>';

        $workbookXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            . '<sheets>' . $wbSheetsXml . '</sheets>'
            . '</workbook>';

        $workbookRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . $wbRelsXml
            . '</Relationships>';

        // Style 0 = default, Style 1 = bold white-on-indigo header, Style 2 = plain text (@) preserving leading zeros
        $stylesXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            . '<fonts count="2">'
            . '<font><sz val="11"/><name val="Calibri"/></font>'
            . '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>'
            . '</fonts>'
            . '<fills count="3">'
            . '<fill><patternFill patternType="none"/></fill>'
            . '<fill><patternFill patternType="gray125"/></fill>'
            . '<fill><patternFill patternType="solid"><fgColor rgb="FF1E3A8A"/><bgColor indexed="64"/></patternFill></fill>'
            . '</fills>'
            . '<borders count="2">'
            . '<border><left/><right/><top/><bottom/><diagonal/></border>'
            . '<border><left style="thin"><color rgb="FFD1D5DB"/></left><right style="thin"><color rgb="FFD1D5DB"/></right><top style="thin"><color rgb="FFD1D5DB"/></top><bottom style="thin"><color rgb="FFD1D5DB"/></bottom><diagonal/></border>'
            . '</borders>'
            . '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            . '<cellXfs count="3">'
            . '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
            . '<xf numFmtId="49" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1"/>'
            . '<xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyNumberFormat="1"/>'
            . '</cellXfs>'
            . '</styleSheet>';

        $zip->addFromString('[Content_Types].xml', $contentTypes);
        $zip->addFromString('_rels/.rels', $rootRels);
        $zip->addFromString('xl/workbook.xml', $workbookXml);
        $zip->addFromString('xl/_rels/workbook.xml.rels', $workbookRels);
        $zip->addFromString('xl/styles.xml', $stylesXml);

        $zip->close();
        $binary = file_get_contents($tmpPath);
        if ($binary === false) {
            throw new RuntimeException('Gagal membaca hasil berkas Excel.');
        }
        return $binary;
    } finally {
        @unlink($tmpPath);
    }
}
