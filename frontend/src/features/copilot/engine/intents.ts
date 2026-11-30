/**
 * Deterministic question understanding: keyword and pattern rules, no language model.
 * Unknown questions are never guessed at: they get an honest "I can't answer that".
 */
import type { PresetId } from '../../../api/types'
import type { ScheduleView } from '../../../domain/resilience'
import { TERMS, WORKSPACE_WORDS, type Term, type Workspace } from './knowledge'

export type IntentId =
  | 'summary'
  | 'battery_hour'
  | 'hour'
  | 'decision'
  | 'bill'
  | 'peak'
  | 'carbon'
  | 'protected_loads'
  | 'critical_unserved'
  | 'comparison'
  | 'objective'
  | 'actions'
  | 'whatif'
  | 'about'
  | 'glossary'
  | 'howto'
  | 'limits'
  | 'solar'
  | 'unsupported'
  | 'clarify'

export type UnsupportedTopic = 'live' | 'devices' | 'control' | 'forecast' | 'export' | 'shifting' | 'attribution'
export type WhatIfTopic = 'battery' | 'grid' | 'solar'

export interface ParsedQuestion {
  intent: IntentId
  hour?: number
  view?: ScheduleView
  presetId?: PresetId
  unsupported?: UnsupportedTopic
  whatIf?: WhatIfTopic[]
  /** The term a definition question asks about. */
  term?: Term
  /** The workspace a how-to question asks about. */
  workspace?: Workspace
  /** "Right now" / "currently" without asking for measurements: the selected simulated hour. */
  simulatedNow?: boolean
  /** "Explain like I am five": the plain-words version of the summary. */
  simple?: boolean
  /** A number the user gave for a what-if ("battery 1200 kWh", "solar 30% lower"). */
  amount?: { value: number; unit: 'kWh' | 'kW' | '%'; direction: 'up' | 'down' | null }
}

const UNSUPPORTED: Array<[UnsupportedTopic, RegExp]> = [
  ['live', /\b(live|real[- ]?time|telemetry|sensors?|meters?|meter readings?|scada|current readings?|streaming)\b/],
  ['control', /\b(turn (on|off)|switch (on|off)|shut (down|off)|control (the|my|our)|dispatch|execute|activate|start the (battery|charger)|command the)\b/],
  ['forecast', /\b(forecasts? (for|of) (tomorrow|next)|tomorrow|next (week|month|year)|yesterday|last (week|month|year)|historical|history|trends?|monthly|yearly|annual|predict(ion|ed|s)?|probabilit(y|ies)|confidence)\b/],
  ['export', /\b(export|sell (power|energy|electricity)|feed[- ]in|net[- ]meter(ing)?)\b/],
  ['shifting', /\b(shift(ed|ing)? (the )?(flexible )?loads?|move (the )?(flexible )?loads?|defer(red)? loads?|reschedul(e|ing) (the )?loads?)\b/],
  ['attribution', /\b(which source|powered by|supplied by|came from (solar|the grid|the battery)|solar powered the|attribut)/],
  ['devices', /\b(hvac|chillers?|air[- ]?condition\w*|boilers?|inverters?|devices?|sensors?|which buildings?|building names?|labs?|hostels?|librar(y|ies)|classrooms?)\b/],
]

const PRESET_NAMES: Array<[RegExp, PresetId]> = [
  [/\bnormal (campus )?day\b/, 'normal_day'],
  [/\bevening (grid )?(failure|outage)\b/, 'evening_grid_failure'],
  [/\bextended (grid )?(failure|outage)\b/, 'extended_grid_failure'],
  [/\bsolar (generation )?disruption\b/, 'solar_disruption'],
  [/\bcombined (extreme )?stress\b/, 'combined_extreme_stress'],
]
/** Every backend preset, in letter order. */
export const PRESET_IDS: readonly PresetId[] = ['normal_day', 'evening_grid_failure', 'extended_grid_failure', 'solar_disruption', 'combined_extreme_stress']

const PRESET_LETTERS: Record<string, PresetId> = {
  a: 'normal_day',
  b: 'evening_grid_failure',
  c: 'extended_grid_failure',
  d: 'solar_disruption',
  e: 'combined_extreme_stress',
}

export function extractHour(text: string): number | undefined {
  const clock = text.match(/\b([01]?\d|2[0-3])[:.][0-5]\d\b/)
  if (clock) return Number(clock[1])
  const ampm = text.match(/\b(1[0-2]|[1-9])\s*(am|pm)\b/)
  if (ampm) {
    const h = Number(ampm[1]) % 12
    return ampm[2] === 'pm' ? h + 12 : h
  }
  const hour = text.match(/\bhour\s*(\d{1,2})\b/) ?? text.match(/\bat\s+(\d{1,2})\b(?!\s*(%|kw|kwh|percent))/)
  if (hour && Number(hour[1]) <= 23) return Number(hour[1])
  if (/\bmidnight\b/.test(text)) return 0
  if (/\b(noon|midday)\b/.test(text)) return 12
  return undefined
}

function extractView(text: string): ScheduleView | undefined {
  // The interface says "without GridWise" / "with GridWise" for the two schedules.
  const baseline = /\b(baseline|without gridwise|simple rules)\b/.test(text)
  const optimized = /\b(optimi[sz](ed|er|ation)|with gridwise)\b/.test(text)
  if (baseline && !optimized) return 'baseline'
  if (/\b(optimi[sz]ed (schedule|plan)|gridwise plan)\b/.test(text) && !baseline) return 'optimized'
  return undefined
}

function extractPreset(text: string): PresetId | undefined {
  const letter = text.match(/\b(?:preset|scenario|case)\s+([a-e])\b/)
  if (letter) return PRESET_LETTERS[letter[1]]
  return PRESET_NAMES.find(([pattern]) => pattern.test(text))?.[1]
}

function extractAmount(text: string): ParsedQuestion['amount'] {
  const match = text.match(/(\d[\d,]*(?:\.\d+)?)\s*(kwh|kw|%|percent)(?![a-z])/)
  if (!match) return undefined
  const value = Number(match[1].replace(/,/g, ''))
  if (!Number.isFinite(value)) return undefined
  const unit = match[2] === 'kwh' ? 'kWh' : match[2] === 'kw' ? 'kW' : '%'
  const direction = /\b(reduc\w*|lower\w*|less|cut\w*|drop\w*|decreas\w*|smaller|halv\w*|down)\b/.test(text)
    ? 'down'
    : /\b(increas\w*|rais\w*|more|bigger|larger|doubl\w*|add\w*|up)\b/.test(text)
      ? 'up'
      : null
  return { value, unit, direction }
}

const has = (text: string, pattern: RegExp) => pattern.test(text)

/** "Now" words. Without a measurement word they mean the hour selected in the simulation. */
const NOW = /\b(right now|now|currently|at the moment|at present|at this moment)\b/
const MEASURED = /\b(live|real[- ]?time|telemetry|sensors?|meters?|meter readings?|scada|readings?|streaming|measured)\b/
const SIMPLE = /\b(like i'?m (5|five)|like i am (5|five)|eli5|to a (child|kid)|for a (child|kid|beginner)|in simple (words|terms)|simply|very simple|non[- ]?technical)\b/

export function parseQuestion(raw: string): ParsedQuestion {
  const text = raw.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim()
  const base = {
    hour: extractHour(text),
    view: extractView(text),
    presetId: extractPreset(text),
    ...(NOW.test(text) && !MEASURED.test(text) ? { simulatedNow: true } : {}),
    ...(SIMPLE.test(text) ? { simple: true } : {}),
  }

  // About GridWise itself, and how to use it, come before everything else.
  if (has(text, /\b(what (is|does) gridwise|gridwise do|what can (you|gridwise|the copilot) (do|answer)|who are you|what is this (app|website|site|product|platform|tool)|how does gridwise work|purpose of (this|gridwise)|^help$|^hi\b|^hello\b)/)) return { ...base, intent: 'about' }
  if (has(text, /\b(how (do|can|should) i|where (do|can|should) i|how to (use|run|read|change|see|find)|which (page|workspace|tab)|where is|get started|guide me|walk me through)\b/)) {
    return { ...base, intent: 'howto', workspace: WORKSPACE_WORDS.find(([, pattern]) => pattern.test(text))?.[0] }
  }
  if (has(text, /\b(limitations?|assumptions?|is (this|it|the data) real|real data|accura\w+|reliab\w+|can i trust|trustworthy|synthetic|what can'?t|cannot (do|tell|know)|caveats?)\b/)) return { ...base, intent: 'limits' }

  for (const [topic, pattern] of UNSUPPORTED) {
    if (pattern.test(text)) return { ...base, intent: 'unsupported', unsupported: topic }
  }

  if (has(text, /\b(what is|what's|whats|what are|what does|what do|meaning of|mean by|define|definition of|explain the term|in simple terms what)\b/)) {
    const term = TERMS.find(([, pattern]) => pattern.test(text))?.[0]
    const asksValue = has(text, /\b(at \d|this hour|during|today|in this scenario|why|how much|how many)\b/)
    if (term && !asksValue) return { ...base, intent: 'glossary', term }
  }

  const whatIfWords = /\b(what if|what happens|what would|impact of|effect of|if we|if the|chang\w*|increas\w*|decreas\w*|reduc\w*|bigger|smaller|larger|doubl\w*|halv\w*)\b/
  if (has(text, whatIfWords)) {
    const topics: Array<[WhatIfTopic, RegExp]> = [
      ['battery', /\bbattery (capacity|size)|bigger battery|smaller battery|larger battery|battery (storage )?(kwh)?\b.*\b(capacity|size|kwh)\b/],
      ['grid', /\b(grid|import) (limit|capacity|connection)|grid limits?\b/],
      ['solar', /\bsolar\b/],
    ]
    const found = topics.filter(([, pattern]) => pattern.test(text)).map(([topic]) => topic)
    if (found.length > 0) return { ...base, intent: 'whatif', whatIf: found, amount: extractAmount(text) }
  }

  // "Why did the optimizer make this decision?": what the schedule does this hour, and the conditions around it.
  if (has(text, /\bwhy\b.*\b(optimi[sz]er|solver|plan|schedule|gridwise|it)\b.*\b(decid\w*|decisions?|choose|chose|choices?|do that|did that|do this|did this|make|made)\b|\bwhy (this|that) (decision|choice)\b/)) {
    return { ...base, intent: 'decision' }
  }
  if (has(text, /\bcritical\b/) && has(text, /\b(not|un)\s?served|unserved|shortfall|at risk|lost|why\b/)) return { ...base, intent: 'critical_unserved' }
  if (has(text, /\b(protect\w*|outages?|resilien\w*|shed\w*|which loads?|load shedding|flexible)\b/)) return { ...base, intent: 'protected_loads' }
  if (has(text, /\b(battery|charg\w*|discharg\w*|soc|state of charge|stored energy|storage)\b/)) return { ...base, intent: 'battery_hour' }
  if (has(text, /\b(solar|pv|panels?|curtail\w*|sunlight|renewables?)\b/)) return { ...base, intent: 'solar' }
  if (has(text, /\b(carbon|emissions?|co2|co₂|green)\b/)) return { ...base, intent: 'carbon' }
  if (has(text, /\b(peak|demand charge|grid import|import from the grid|grid dependen\w*)\b/)) return { ...base, intent: 'peak' }
  if (has(text, /\b(bill|bills|cost|costs|cheaper|expensive|price|tariff|money|saving|savings|rupees?|₹|inr)\b/)) return { ...base, intent: 'bill' }
  if (has(text, /\b(objective|weights?|minimi[sz]\w*|carbon price|how does the optimi[sz]er|what does the optimi[sz]er)\b/)) return { ...base, intent: 'objective' }
  if (has(text, /\b(actions?|recommend\w*|should (we|i|the operator|operators)|consider|operators?|what to do|advice|advise|suggest\w*)\b/)) return { ...base, intent: 'actions' }
  if (has(text, /\b(differ\w*|compar\w*|versus|vs\.?|baseline)\b/)) return { ...base, intent: 'comparison' }
  if (
    base.simple ||
    has(text, /\b(summar\w*|overview|simple language|plain language|this scenario|the scenario|tell me about|what is going on|explain (the |these |this |my )?(optimi[sz]\w* )?(results?|outcomes?)|optimi[sz]ation results?|results? of the optimi[sz]\w*)\b/)
  ) {
    return { ...base, intent: 'summary' }
  }
  if (base.hour !== undefined || base.simulatedNow || has(text, /\b(this hour|that hour|happen\w*)\b/)) return { ...base, intent: 'hour' }
  return { ...base, intent: 'clarify' }
}
