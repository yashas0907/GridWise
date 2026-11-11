/**
 * Friendly names for the backend contract, generated from the backend's OpenAPI document
 * with `npm run gen:api` (see README). Never edit the generated files by hand.
 *
 * Two generated files, because one schema means two things:
 * - schema.gen.ts: RESPONSES. Fields with a backend default are always present in what the
 *   backend returns, so they are required here.
 * - schema.request.gen.ts: REQUESTS. The backend fills in defaults, so those fields are
 *   optional when sending.
 */
import type { components } from './schema.gen'
import type { components as requestComponents } from './schema.request.gen'

type Schemas = components['schemas']
type RequestSchemas = requestComponents['schemas']

// ---- what the backend returns ---------------------------------------------------------
type GeneratedScenario = Schemas['CampusScenario']

/**
 * A scenario as the backend returns it. The generator marks battery, ev, grid, billing,
 * resilience, solar_multiplier and grid.availability optional because the backend builds
 * them with Pydantic default_factory, which emits no "default" keyword in OpenAPI. The
 * backend always serializes them in responses, so they are required here.
 */
export type CampusScenario = Omit<
  GeneratedScenario,
  'battery' | 'ev' | 'grid' | 'billing' | 'resilience' | 'solar_multiplier'
> & {
  solar_multiplier: number[]
  battery: NonNullable<GeneratedScenario['battery']>
  ev: NonNullable<GeneratedScenario['ev']>
  grid: Required<NonNullable<GeneratedScenario['grid']>>
  billing: NonNullable<GeneratedScenario['billing']>
  resilience: NonNullable<GeneratedScenario['resilience']>
}
export type PresetSummary = Schemas['PresetSummary']
export type PresetId = PresetSummary['id']

// ---- what the frontend sends ----------------------------------------------------------
export type OptimizationRunRequest = RequestSchemas['OptimizationRunRequest']
/** A scenario as it may be sent: anything with a backend default may be left out. */
export type CampusScenarioInput = RequestSchemas['CampusScenario']

// ---- run results (responses) ----------------------------------------------------------
export type OptimizationRunResponse = Omit<Schemas['OptimizationRunResponse'], 'scenario'> & {
  scenario: CampusScenario
}
export type OptimizationWeights = Schemas['OptimizationWeights']
export type HourlySchedule = Schemas['HourlySchedule']
export type ScheduleMetrics = Schemas['ScheduleMetrics']
export type MetricComparison = Schemas['MetricComparison']
export type ImprovementMetrics = Schemas['ImprovementMetrics']
export type ResilienceMetrics = Schemas['ResilienceMetrics']
export type ResilienceStatus = ResilienceMetrics['resilience_status']
export type SolverInfo = Schemas['SolverInfo']
export type PriorityStage = Schemas['PriorityStage']
export type SolverStatus = SolverInfo['status']
export type Assumption = Schemas['Assumption']
export type Verdict = MetricComparison['verdict']

/** GET /api/health returns a plain dict (no response model), so it is typed here. */
export interface HealthResponse {
  status: 'ok'
  service: string
  version: string
  environment: string
  timestamp: string
}
