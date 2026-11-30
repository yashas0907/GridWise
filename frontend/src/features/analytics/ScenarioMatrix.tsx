import type { UseQueryResult } from '@tanstack/react-query'
import type { OptimizationRunResponse, PresetId, PresetSummary } from '../../api/types'
import { cn, Skeleton, useMediaQuery } from '../../design'
import { CHART_COLORS, ENERGY_COLORS } from '../../domain/energy'
import { formatEnergy, formatInr, formatNumber, formatPercent, formatPower } from '../../domain/format'
import { splitPresetName, type ScheduleView } from '../../domain/resilience'
import { matrixRow, SCHEDULES, type MatrixCells, type MatrixRow, type ShownVerdict } from './analyticsModel'

export interface PresetEntry {
  preset: PresetSummary
  query: UseQueryResult<OptimizationRunResponse, Error>
}

const WORD: Record<ShownVerdict, string> = { improved: 'Better', worsened: 'Worse', unchanged: 'Same', neutral: 'No verdict', unavailable: '—' }
const TONE: Record<ShownVerdict, string> = {
  improved: 'text-emerald',
  worsened: 'text-danger',
  unchanged: 'text-fg-subtle',
  neutral: 'text-fg-subtle',
  unavailable: 'text-fg-subtle',
}
const LABEL: Record<ScheduleView, string> = { baseline: 'Without GridWise', optimized: 'With GridWise' }

type Column = {
  key: keyof MatrixCells
  label: string
  format: (c: MatrixCells) => string
  verdict?: keyof MatrixRow['verdicts']
}

const COLUMNS: Column[] = [
  { key: 'bill', label: 'Electricity bill', format: (c) => formatInr(c.bill), verdict: 'bill' },
  { key: 'servedKwh', label: 'Energy delivered', format: (c) => formatEnergy(c.servedKwh, 0) },
  { key: 'billPerKwh', label: 'Cost per kWh delivered', format: (c) => (c.billPerKwh === null ? 'unavailable' : `${formatInr(c.billPerKwh, 2)}/kWh`) },
  { key: 'peakKw', label: 'Peak grid use', format: (c) => formatPower(c.peakKw), verdict: 'peak' },
  { key: 'carbonKg', label: 'Carbon', format: (c) => `${formatNumber(c.carbonKg, 0)} kg`, verdict: 'carbon' },
  { key: 'criticalServedPct', label: 'Essential power kept on', format: (c) => formatPercent(c.criticalServedPct), verdict: 'criticalServed' },
  { key: 'unservedCriticalKwh', label: 'Essential power lost', format: (c) => formatEnergy(c.unservedCriticalKwh), verdict: 'unservedCritical' },
  { key: 'unservedFlexibleKwh', label: 'Less urgent use paused', format: (c) => formatEnergy(c.unservedFlexibleKwh, 0), verdict: 'unservedFlexible' },
  { key: 'terminalShortfallKwh', label: 'Battery short for tomorrow', format: (c) => formatEnergy(c.terminalShortfallKwh) },
]

function Flags({ row }: { row: MatrixRow }) {
  const flags: Array<[string, string]> = []
  if (row.baselineInfeasible) flags.push(['Without GridWise a limit is broken: these are not real savings', 'border-danger/40 text-danger'])
  if (row.baselineShortfall) {
    flags.push([`Without GridWise the battery ends ${formatEnergy(row.cells.baseline.terminalShortfallKwh)} emptier than it must: its bill is not a fair comparison`, 'border-warning/40 text-warning'])
  }
  if (row.optimizedShortfall) flags.push([`With GridWise the battery ends ${formatEnergy(row.cells.optimized.terminalShortfallKwh)} emptier than tomorrow needs`, 'border-warning/40 text-warning'])
  if (flags.length === 0) return null
  return (
    <ul className="mt-1.5 space-y-1">
      {flags.map(([text, tone]) => (
        <li key={text} className={cn('rounded-control border px-2 py-1 text-[11px] leading-snug', tone)}>
          {text}
        </li>
      ))}
    </ul>
  )
}

function Cell({ row, view, column }: { row: MatrixRow; view: ScheduleView; column: Column }) {
  const verdict = view === 'optimized' && column.verdict ? row.verdicts[column.verdict] : null
  return (
    <>
      <span className="block text-fg tabular">{column.format(row.cells[view])}</span>
      {verdict && verdict !== 'unavailable' && <span className={cn('block text-[11px] font-medium', TONE[verdict])}>{WORD[verdict]}</span>}
    </>
  )
}

function PresetTitle({ preset, selected, onSelect }: { preset: PresetSummary; selected: boolean; onSelect: (id: PresetId) => void }) {
  const { letter, title } = splitPresetName(preset.name)
  return (
    <button type="button" onClick={() => onSelect(preset.id)} aria-pressed={selected} className="text-left">
      <span className={cn('mr-1.5 inline-flex size-5 items-center justify-center rounded-control text-[11px] font-semibold', selected ? 'bg-accent text-ink-950' : 'bg-surface-700 text-fg-muted')}>
        {letter ?? '•'}
      </span>
      <span className="text-sm font-medium text-fg hover:underline">{title}</span>
      {selected && <span className="sr-only"> (selected)</span>}
    </button>
  )
}

function Pending({ entry }: { entry: PresetEntry }) {
  return entry.query.isError ? (
    <span className="text-xs text-danger">Unavailable: {entry.query.error.message}</span>
  ) : (
    <span aria-busy className="inline-flex items-center gap-2 text-xs text-fg-subtle">
      <Skeleton className="h-4 w-24" /> Solving…
    </span>
  )
}

/** Small multiples: one bar per schedule per preset, scaled to the largest value shown. */
function Bars({ rows, title, value, format, note }: { rows: MatrixRow[]; title: string; value: (c: MatrixCells) => number | null; format: (v: number) => string; note?: (row: MatrixRow, view: ScheduleView) => string }) {
  const max = Math.max(1e-9, ...rows.flatMap((row) => SCHEDULES.map((view) => value(row.cells[view]) ?? 0)))
  return (
    <figure className="m-0 min-w-0 rounded-panel border border-line bg-surface-900 p-4">
      <figcaption className="text-sm font-medium text-fg">{title}</figcaption>
      <div className="mt-3 space-y-3">
        {rows.map((row) => (
          <div key={row.presetId}>
            <p className="text-xs text-fg-muted">
              {row.letter ? `${row.letter} · ` : ''}
              {row.title}
            </p>
            {SCHEDULES.map((view) => {
              const v = value(row.cells[view])
              return (
                <div key={view} className="mt-1 flex items-center gap-2 text-[11px] tabular">
                  <span className="w-16 shrink-0 text-fg-subtle">{LABEL[view]}</span>
                  <span className="h-2.5 min-w-0 flex-1 rounded-full bg-surface-800">
                    <span
                      className="block h-full rounded-full"
                      style={{
                        width: `${v === null ? 0 : (100 * v) / max}%`,
                        backgroundColor: view === 'optimized' ? ENERGY_COLORS.grid : undefined,
                        backgroundImage: view === 'baseline' ? `repeating-linear-gradient(45deg, ${CHART_COLORS.tariff} 0 3px, transparent 3px 6px)` : undefined,
                      }}
                    />
                  </span>
                  <span className="w-28 shrink-0 text-right text-fg">
                    {v === null ? 'unavailable' : format(v)}
                    {note && <span className="block text-fg-subtle">{note(row, view)}</span>}
                  </span>
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </figure>
  )
}

/** All five presets, in their fixed A-E order. Nothing here is ranked. */
export function ScenarioMatrix({ entries, selected, onSelect }: { entries: PresetEntry[]; selected: PresetId; onSelect: (id: PresetId) => void }) {
  const wide = useMediaQuery('(min-width: 768px)')
  const rows = entries.flatMap((entry) => (entry.query.data ? [matrixRow(entry.preset, entry.query.data)] : []))
  const byId = new Map(rows.map((row) => [row.presetId, row]))

  return (
    <div className="space-y-4">
      <p role="note" className="rounded-control border border-warning/30 bg-warning/5 px-3 py-2 text-sm leading-relaxed text-warning">
        Read the bill together with the energy delivered: a blackout day can look cheaper only because less power was delivered.
      </p>

      {rows.length > 0 && (
        <div role="group" className="grid grid-cols-1 gap-4 lg:grid-cols-3" aria-label="The same figures as bars">
          <Bars rows={rows} title="Electricity bill (with energy delivered)" value={(c) => c.bill} format={(v) => formatInr(v)} note={(row, view) => `${formatEnergy(row.cells[view].servedKwh, 0)} delivered`} />
          <Bars rows={rows} title="Essential power kept on" value={(c) => c.criticalServedPct} format={(v) => formatPercent(v)} />
          <Bars rows={rows} title="Carbon emissions" value={(c) => c.carbonKg} format={(v) => `${formatNumber(v, 0)} kg`} />
        </div>
      )}

      {/* Every figure, one click away: the bars above carry the headline comparison. */}
      <details className="group rounded-panel border border-line bg-surface-900 print:border-0">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-5 text-sm font-medium text-fg hover:text-accent [&::-webkit-details-marker]:hidden">
          <span aria-hidden className="text-fg-subtle transition-transform group-open:rotate-90">›</span>
          Show the full table
        </summary>
        <div className="px-3 pb-4">
      {wide ? (
        <div tabIndex={0} role="region" aria-label="Five presets comparison, scrollable" className="max-w-full overflow-x-auto rounded-panel border border-line print:overflow-visible">
          <table className="analytics-matrix w-full min-w-[1080px] text-sm print:min-w-0 print:text-[9.5px]" aria-label="Five presets, baseline and optimized">
            <thead className="bg-surface-800 text-xs text-fg-subtle">
              <tr>
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  Scenario
                </th>
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  Plan
                </th>
                {COLUMNS.map((column) => (
                  <th key={column.key} scope="col" className="px-3 py-2 text-right font-medium">
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => {
                const row = byId.get(entry.preset.id)
                if (!row) {
                  return (
                    <tr key={entry.preset.id} className="border-t border-line">
                      <th scope="row" className="px-3 py-3 text-left align-top font-normal">
                        <PresetTitle preset={entry.preset} selected={entry.preset.id === selected} onSelect={onSelect} />
                      </th>
                      <td colSpan={COLUMNS.length + 1} className="px-3 py-3">
                        <Pending entry={entry} />
                      </td>
                    </tr>
                  )
                }
                return SCHEDULES.map((view, index) => (
                  <tr key={`${row.presetId}-${view}`} className={cn(index === 0 && 'border-t border-line', row.presetId === selected && 'bg-accent/5')} data-preset={row.presetId} data-schedule={view}>
                    {index === 0 && (
                      <th scope="rowgroup" rowSpan={2} className="w-72 px-3 py-3 text-left align-top font-normal">
                        <PresetTitle preset={entry.preset} selected={entry.preset.id === selected} onSelect={onSelect} />
                        <Flags row={row} />
                      </th>
                    )}
                    <th scope="row" className="px-3 py-2 text-left align-top text-xs font-normal text-fg-muted">
                      {LABEL[view]}
                    </th>
                    {COLUMNS.map((column) => (
                      <td key={column.key} className="whitespace-nowrap px-3 py-2 text-right align-top">
                        <Cell row={row} view={view} column={column} />
                      </td>
                    ))}
                  </tr>
                ))
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="space-y-3" aria-label="Five presets, baseline and optimized">
          {entries.map((entry) => {
            const row = byId.get(entry.preset.id)
            return (
              <li key={entry.preset.id} className={cn('rounded-panel border bg-surface-900 p-4', entry.preset.id === selected ? 'border-accent/40' : 'border-line')} data-preset={entry.preset.id}>
                <PresetTitle preset={entry.preset} selected={entry.preset.id === selected} onSelect={onSelect} />
                {!row ? (
                  <div className="mt-2">
                    <Pending entry={entry} />
                  </div>
                ) : (
                  <>
                    <Flags row={row} />
                    <table className="mt-3 w-full text-xs" aria-label={`${entry.preset.name}, baseline and optimized`}>
                      <thead className="text-fg-subtle">
                        <tr>
                          <th scope="col" className="py-1 text-left font-normal">
                            Metric
                          </th>
                          <th scope="col" className="py-1 text-right font-normal">
                            Baseline
                          </th>
                          <th scope="col" className="py-1 text-right font-normal">
                            Optimized
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {COLUMNS.map((column) => (
                          <tr key={column.key} className="border-t border-line">
                            <th scope="row" className="py-1.5 pr-2 text-left font-normal text-fg-muted">
                              {column.label}
                            </th>
                            <td className="py-1.5 text-right align-top">
                              <Cell row={row} view="baseline" column={column} />
                            </td>
                            <td className="py-1.5 text-right align-top">
                              <Cell row={row} view="optimized" column={column} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}

        </div>
      </details>
    </div>
  )
}
