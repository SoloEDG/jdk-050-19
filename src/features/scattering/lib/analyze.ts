import type { ArmEvidence, Point, ScatteringStudy } from '../../../shared/types';
import {
  betaExtrema, evidenceBox, intersectArm, naiveBeta, targetBoxes,
  type BetaExtrema, type HeadingRange, type Witness as WitnessShape,
} from './geometry';

export type ScatterVerdict = 'above' | 'below' | 'ambiguous' | 'incomplete';
export type Witness = WitnessShape & { assignment: string[] };

export interface ArmSummary { total: number; active: number; contested: number; locked: number }

export interface ScatteringResult {
  verdict: ScatterVerdict;
  reason: string;
  min: number | null;
  max: number | null;
  minWitness: Witness | null;
  maxWitness: Witness | null;
  naive: { low: number; high: number } | null;
  naiveCrossesThreshold: boolean;
  consistentVertex: boolean;
  consistentAssignment: boolean;
  feasibleAssignments: number;
  vertexCount: number;
  front: ArmSummary;
  rear: ArmSummary;
  threshold: number;
}

const GRID_STEP = 6;
const MAX_OPTIONAL = 10;

function summarize(arm: ArmEvidence[]): ArmSummary {
  return {
    total: arm.length,
    active: arm.filter(item => !item.lockedOut).length,
    contested: arm.filter(item => item.contested && !item.lockedOut).length,
    locked: arm.filter(item => item.lockedOut).length,
  };
}

/** 把方向区间平移到指定公共参考帧（整周偏移，保持区间宽度不变） */
function toFrame(range: HeadingRange, ref: number): HeadingRange {
  const mid = (range.low + range.high) / 2;
  const shift = Math.round((mid - ref) / (Math.PI * 2)) * Math.PI * 2;
  return { low: range.low - shift, high: range.high - shift };
}
function mergeRange(union: HeadingRange | null, range: HeadingRange, ref: number): HeadingRange {
  const framed = toFrame(range, ref);
  if (!union) return framed;
  return { low: Math.min(union.low, framed.low), high: Math.max(union.high, framed.high) };
}

function meanBearing(arm: ArmEvidence[], center: Point): number {
  const mean = {
    x: arm.reduce((sum, item) => sum + item.at.x, 0) / arm.length,
    y: arm.reduce((sum, item) => sum + item.at.y, 0) / arm.length,
  };
  return Math.atan2(mean.y - center.y, mean.x - center.x);
}

interface JointCase { vertex: Point; assignment: string[]; extrema: BetaExtrema }

export function analyzeScattering(study: ScatteringStudy): ScatteringResult {
  const threshold = study.threshold;
  const frontAll = study.evidence.filter(item => item.arm === 'front');
  const rearAll = study.evidence.filter(item => item.arm === 'rear');
  const empty: ScatteringResult = {
    verdict: 'incomplete', reason: '', min: null, max: null, minWitness: null, maxWitness: null,
    naive: null, naiveCrossesThreshold: false, consistentVertex: false, consistentAssignment: false,
    feasibleAssignments: 0, vertexCount: 0, front: summarize(frontAll), rear: summarize(rearAll), threshold,
  };
  const active = study.evidence.filter(item => !item.lockedOut);
  const front = active.filter(item => item.arm === 'front');
  const rear = active.filter(item => item.arm === 'rear');
  if (!front.length || !rear.length) {
    return { ...empty, reason: !front.length && !rear.length ? '两条观测臂都还没有有效命中点' :
      `${!front.length ? '前侧' : '后侧'}观测臂缺少有效命中点，无法定义一次散射的两个端点` };
  }

  // 可竞争点是可选证据；非竞争点（含漏采间隙由人工选定的确定点）在每个联合假设中强制保留
  const optional = active.filter(item => item.contested)
    .sort((a, b) => distance(a.at, study.target) - distance(b.at, study.target)).slice(0, MAX_OPTIONAL);
  const optionalIds = new Set(optional.map(item => item.id));
  const vertices = targetBoxes(study.target, GRID_STEP);
  // 两臂共用同一参考帧，朴素极值相减才有物理意义
  const commonRef = (meanBearing(front, study.target) + meanBearing(rear, study.target)) / 2;

  // 第一遍：枚举「证据分配 × 靶内交会点」的全部联合可行假设，记录全局角度包络
  const cases: JointCase[] = [];
  let frontUnion: HeadingRange | null = null;
  let rearUnion: HeadingRange | null = null;
  const feasibleAssignmentIds = new Set<string>();

  for (let mask = 0; mask < (1 << optional.length); mask++) {
    const chosen = new Set(optional.filter((_, index) => mask & (1 << index)).map(item => item.id));
    const members = active.filter(item => !optionalIds.has(item.id) || chosen.has(item.id));
    const armFront = members.filter(item => item.arm === 'front');
    const armRear = members.filter(item => item.arm === 'rear');
    if (!armFront.length || !armRear.length) continue;
    const frontBoxes = armFront.map(item => evidenceBox(item, study.boxRadius));
    const rearBoxes = armRear.map(item => evidenceBox(item, study.boxRadius));
    const assignment = members.map(item => item.id);
    const assignmentId = assignment.slice().sort().join('|');

    for (const vertex of vertices) {
      const frontRange = intersectArm(vertex, frontBoxes);
      const rearRange = intersectArm(vertex, rearBoxes);
      if (!frontRange || !rearRange) continue;
      frontUnion = mergeRange(frontUnion, frontRange, commonRef);
      rearUnion = mergeRange(rearUnion, rearRange, commonRef);
      feasibleAssignmentIds.add(assignmentId);
      cases.push({ vertex, assignment, extrema: betaExtrema(frontRange, rearRange) });
    }
  }

  if (!cases.length || !frontUnion || !rearUnion) {
    return { ...empty, reason: '所有靶内交会点与证据分配组合都无法同时穿过两臂的误差盒' };
  }

  const globalMin = Math.min(...cases.map(item => item.extrema.min));
  const globalMax = Math.max(...cases.map(item => item.extrema.max));

  // 第二遍：优先在同一个联合假设（同一交会点、同一证据分配）内同时给出两个端点见证，
  // 避免把不同假设下的方向极值相减而凭空造出一次跨阈值事件。
  let best: { item: JointCase; span: number } | null = null;
  for (const item of cases) {
    const span = item.extrema.max - item.extrema.min;
    if (!best || span > best.span) best = { item, span };
  }
  const anchor = best!.item;
  const minWitness: Witness = {
    vertex: anchor.vertex, assignment: anchor.assignment,
    beta: anchor.extrema.min, ...anchor.extrema.minHeadings,
  };
  const maxWitness: Witness = {
    vertex: anchor.vertex, assignment: anchor.assignment,
    beta: anchor.extrema.max, ...anchor.extrema.maxHeadings,
  };

  // 判定仍基于全部联合假设的真实全局包络；见证线则来自同一个可复核的交会假设
  const min = globalMin, max = globalMax;
  const naive = naiveBeta(frontUnion, rearUnion);
  const limit = threshold * Math.PI / 180; // 界面阈值以角度录入，内部角度为弧度
  const verdict: ScatterVerdict = min > limit ? 'above' : max < limit ? 'below' : 'ambiguous';
  const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i]);
  return {
    verdict, reason: '', min, max, minWitness, maxWitness, naive,
    naiveCrossesThreshold: naive.high > limit && max <= limit + 1e-9,
    consistentVertex: samePoint(minWitness.vertex, maxWitness.vertex),
    consistentAssignment: sameSet(minWitness.assignment, maxWitness.assignment),
    feasibleAssignments: feasibleAssignmentIds.size,
    vertexCount: vertices.length,
    front: summarize(frontAll), rear: summarize(rearAll), threshold,
  };
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
function samePoint(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;
}
