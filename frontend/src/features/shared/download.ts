/**
 * File exports without any dependency: CSV text built here, saved with a Blob and a temporary
 * link. Numbers are written with JavaScript's shortest round-trip form, so a value read back
 * from the file is exactly the number the backend sent.
 */

export type CsvCell = string | number | boolean | null | undefined

/**
 * One cell as RFC 4180 CSV. Missing values (null, undefined, NaN, ±Infinity) become an empty
 * cell, never 0. Text containing a comma, quote, CR or LF is quoted, with quotes doubled.
 */
export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : ''
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

/** Rows to CSV text with CRLF line endings (what spreadsheet programs expect). */
export function toCsv(rows: ReadonlyArray<ReadonlyArray<CsvCell>>): string {
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

/** A file name made only of safe characters. */
export function safeFileName(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
}

/** Saves text as a file in the browser. CSV gets a byte-order mark so Excel reads UTF-8 (₹, CO₂). */
export function downloadText(fileName: string, text: string, mime: 'text/csv' | 'application/json'): void {
  const body = mime === 'text/csv' ? `﻿${text}` : text
  const blob = new Blob([body], { type: `${mime};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = safeFileName(fileName)
  link.rel = 'noopener'
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  link.remove()
  // Revoke after the click has been handled, so the download is not cut off.
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
