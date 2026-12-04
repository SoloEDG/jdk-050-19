export { ScatterPanel } from './ui/ScatterPanel';
export { analyzeScattering } from './lib/analyze';
export type { ScatteringResult, ScatterVerdict, Witness } from './lib/analyze';
export { drawScatterOverlay } from './lib/overlay';
export type { ScatterOverlay } from './lib/overlay';
export {
  DEFAULT_BOX_RADIUS, DEFAULT_THRESHOLD, EVIDENCE_PICK_LIMIT,
  addEvidence, emptyStudy, isContested, makeEvidence, nearestHit, pruneEvidence, toDegrees, verdictLabels,
} from './model/scatter';
export type { ScatterTool } from './model/scatter';
