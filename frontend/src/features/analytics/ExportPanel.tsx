import { Download, FileJson, Printer } from 'lucide-react'
import type { OptimizationRunResponse, PresetId } from '../../api/types'
import { downloadText, toCsv } from '../shared/download'
import { hourlyScheduleCsv, metricComparisonCsv, rawJson, scenarioMatrixCsv, type MatrixRow } from './analyticsModel'

const button =
  'inline-flex items-center gap-2 rounded-control border border-line-strong bg-surface-800 px-3 py-2 text-sm text-fg transition-colors disabled:cursor-not-allowed disabled:opacity-50'

/**
 * Exports of exactly what the backend returned: CSV at full precision, the raw JSON response,
 * and a print layout for "Save as PDF". The export time is this browser's clock.
 */
export function ExportPanel({ presetId, run, matrix, matrixComplete }: { presetId: PresetId; run: OptimizationRunResponse; matrix: MatrixRow[]; matrixComplete: boolean }) {
  const stamp = () => new Date().toISOString()
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <button type="button" className={button} onClick={() => downloadText(`gridwise-${presetId}-hourly-schedule.csv`, toCsv(hourlyScheduleCsv(presetId, run, stamp())), 'text/csv')}>
          <Download aria-hidden size={15} /> Hourly schedule (CSV)
        </button>
        <button type="button" className={button} onClick={() => downloadText(`gridwise-${presetId}-metric-comparison.csv`, toCsv(metricComparisonCsv(presetId, run, stamp())), 'text/csv')}>
          <Download aria-hidden size={15} /> Metric comparison (CSV)
        </button>
        <button
          type="button"
          className={button}
          disabled={!matrixComplete}
          onClick={() => downloadText('gridwise-scenario-matrix.csv', toCsv(scenarioMatrixCsv(matrix, stamp())), 'text/csv')}
        >
          <Download aria-hidden size={15} /> Five-preset matrix (CSV)
        </button>
        <button type="button" className={button} onClick={() => downloadText(`gridwise-${presetId}-response.json`, rawJson(run), 'application/json')}>
          <FileJson aria-hidden size={15} /> Raw API response (JSON)
        </button>
        <button type="button" className={button} onClick={() => window.print()}>
          <Printer aria-hidden size={15} /> Print / Save as PDF
        </button>
      </div>
      {!matrixComplete && <p className="text-xs text-fg-subtle">The matrix export becomes available when all five presets have results.</p>}
      <details className="text-xs text-fg-subtle">
        <summary className="cursor-pointer select-none font-medium text-fg-muted hover:text-fg">About these files</summary>
      <ul className="mt-2 list-disc space-y-1 pl-5 leading-relaxed">
        <li>CSV files keep the backend’s full numeric precision. Missing values are left empty, never written as 0.</li>
        <li>
          Every row says <span className="font-mono">data_source=simulated</span>. <span className="font-mono">exported_at_browser_time</span> is when
          this browser made the file, not when the backend solved the scenario (the backend does not record that).
        </li>
        <li>
          Columns ending in <span className="font-mono">_derived</span> are calculated here from backend values (energy served, billed cost per kWh
          served); all other numbers are backend fields.
        </li>
        <li>The JSON file is the selected preset’s response as received. The PDF is produced by your browser’s print dialog.</li>
      </ul>
      </details>
    </div>
  )
}
