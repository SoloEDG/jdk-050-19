import type { ArmEvidence, Point, TargetBox } from '../../../shared/types';

/** 把角度归一到 (-π, π] */
export function wrapAngle(theta: number): number {
  let value = theta % (Math.PI * 2);
  if (value > Math.PI) value -= Math.PI * 2;
  if (value <= -Math.PI) value += Math.PI * 2;
  return value;
}

/**
 * 把角度平移到以 ref 为中心、跨度 2π 的参考帧。
 * 用显式最短角差选择 2π 分支，避免两个参考帧相差近 π 时选错周期。
 */
function shiftNear(theta: number, ref: number): number {
  let delta = (theta - ref) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta <= -Math.PI) delta += Math.PI * 2;
  return ref + delta;
}

/** 平移到参考帧并同时返回所用的整周偏移 cycle，满足 result = theta + cycle */
function shiftWithCycle(theta: number, ref: number): { value: number; cycle: number } {
  const value = shiftNear(theta, ref);
  return { value, cycle: value - theta };
}

export interface HeadingRange { low: number; high: number }
export interface Box { x: number; y: number; half: number }

export interface Witness {
  vertex: Point;
  beta: number;
  front: number;
  rear: number;
}

/**
 * 从顶点 v 观察轴对齐方形盒 b，给出所有穿过该盒的射线方向角区间（弧度）。
 * 顶点在盒内时任意方向都可行，返回 null 表示该盒不构成约束。
 * 盒角不是切线点：四条边各自给出一个张角边界，取其并集的包络才是精确方向锥。
 */
export function headingThroughBox(v: Point, b: Box): HeadingRange | null {
  const minX = b.x - b.half, maxX = b.x + b.half, minY = b.y - b.half, maxY = b.y + b.half;
  if (v.x >= minX && v.x <= maxX && v.y >= minY && v.y <= maxY) return null;
  const center = Math.atan2(b.y - v.y, b.x - v.x);
  // 四条边相对顶点的方向边界（视线与每条边所在直线的夹角）
  const bounds = [
    Math.atan2(minY - v.y, maxX - v.x),
    Math.atan2(maxY - v.y, maxX - v.x),
    Math.atan2(maxY - v.y, minX - v.x),
    Math.atan2(minY - v.y, minX - v.x),
  ].map(theta => shiftNear(theta, center));
  return { low: Math.min(...bounds), high: Math.max(...bounds) };
}

/**
 * 一条观测臂在给定顶点的可行方向区间：所有证据误差盒方向区间的交集。
 * 任一盒与其余约束互斥（区间不相交）即返回 null；
 * 顶点落入任一证据盒内意味着散射点与观测点重合，不构成有效远距离交会，同样排除。
 * 所有区间先平移到首个约束的固定参考帧，避免随交集中点漂移导致错切。
 */
export function intersectArm(vertex: Point, boxes: Box[]): HeadingRange | null {
  let low = -Infinity, high = Infinity, anchored = false, ref = 0;
  for (const box of boxes) {
    const range = headingThroughBox(vertex, box);
    if (range === null) return null; // 顶点在证据盒内：无效交会
    if (!anchored) {
      ref = (range.low + range.high) / 2;
      low = range.low; high = range.high; anchored = true; continue;
    }
    const nextLow = shiftNear(range.low, ref);
    const nextHigh = shiftNear(range.high, ref);
    low = Math.max(low, nextLow);
    high = Math.min(high, nextHigh);
    if (low > high + 1e-9) return null;
  }
  return anchored ? { low, high } : null;
}

/** 两条臂的方向极值相减得到的独立（朴素）射线夹角——不保证来自同一交会假设 */
export function naiveBeta(front: HeadingRange, rear: HeadingRange): { low: number; high: number } {
  let low = Infinity, high = -Infinity;
  for (const f of [front.low, front.high]) for (const r of [rear.low, rear.high]) {
    const beta = Math.PI - Math.abs(wrapAngle(r - f));
    low = Math.min(low, beta);
    high = Math.max(high, beta);
  }
  return { low, high };
}

export interface BetaExtrema {
  min: number; max: number;
  minHeadings: { front: number; rear: number };
  maxHeadings: { front: number; rear: number };
}

function headingsFor(delta: number, front: HeadingRange, rear: HeadingRange): { front: number; rear: number } {
  // 在原始帧内、约束 r = wrap(f + delta) 下，扫描前侧区间找一对都可行的方向。
  // 约束关于 f 线性（在同一 2π 周期内），可行域是区间，取其中点即可。
  const candidates = [
    front.low, front.high, (front.low + front.high) / 2,
    ...[rear.low, rear.high].map(r => r - delta),
  ];
  for (const f of candidates) {
    const r = f + delta;
    if (f >= front.low - 1e-9 && f <= front.high + 1e-9 &&
        r >= rear.low - 1e-9 && r <= rear.high + 1e-9) {
      return { front: f, rear: r };
    }
  }
  // 回退：把后侧候选绕最短角差归一后再判一次
  for (const r0 of [rear.low, rear.high, (rear.low + rear.high) / 2]) {
    const f = r0 - delta;
    if (f >= front.low - 1e-9 && f <= front.high + 1e-9) {
      return { front: f, rear: r0 };
    }
  }
  return { front: (front.low + front.high) / 2, rear: (rear.low + rear.high) / 2 };
}

/**
 * 同一个联合交会假设下的散射（偏转）角精确极值。
 * 先把两条臂的方向区间平移到同一参考帧，令 d = r - f；
 * 射线夹角 γ = |wrap(d)|，散射角 β = π - γ。
 * γ 是分段线性折面，其极值只落在 d 区间端点或其内部的奇数倍 π 折线上；
 * 这样每个 β 端点都对应同一个顶点、同一组证据盒下的一对可行方向。
 */
export function betaExtrema(front: HeadingRange, rear: HeadingRange): BetaExtrema {
  const ref = (front.low + front.high) / 2;
  const fLo = shiftWithCycle(front.low, ref), fHi = shiftWithCycle(front.high, ref);
  const rLo = shiftWithCycle(rear.low, ref), rHi = shiftWithCycle(rear.high, ref);
  // 同一区间两端平移量一致（窄锥不跨周期），取任一端的 cycle 即可还原
  const fLow = fLo.value, fHigh = fHi.value, rLow = rLo.value, rHigh = rHi.value;
  const lo = rLow - fHigh, hi = rHigh - fLow;
  const candidates: number[] = [lo, hi];
  // |wrap(d)| 的折点在 d=(2k+1)π（γ=0，即偏转角 β=π 的位置）；只纳入真正落在 d 区间内的
  const kStart = Math.ceil((lo / Math.PI - 1) / 2);
  const kEnd = Math.floor((hi / Math.PI + 1) / 2);
  for (let k = kStart; k <= kEnd; k++) {
    const fold = (2 * k + 1) * Math.PI;
    if (fold >= lo - 1e-9 && fold <= hi + 1e-9) candidates.push(fold);
  }
  let min = Infinity, max = -Infinity, minDelta = lo, maxDelta = lo;
  for (const delta of candidates) {
    const beta = Math.PI - Math.abs(wrapAngle(delta));
    if (beta < min) { min = beta; minDelta = delta; }
    if (beta > max) { max = beta; maxDelta = delta; }
  }
  // 极值在公共帧求解；见证方向在原始帧区间内取满足同一 r-f=delta 的可行对
  const minHeadings = headingsFor(wrapAngle(shiftDelta(minDelta, fLo.cycle, rLo.cycle)), front, rear);
  const maxHeadings = headingsFor(wrapAngle(shiftDelta(maxDelta, fLo.cycle, rLo.cycle)), front, rear);
  return { min, max, minHeadings, maxHeadings };
}

/** 公共帧里的 delta 换算回原始帧：r_orig - f_orig = delta + cycle_f - cycle_r */
function shiftDelta(commonDelta: number, frontCycle: number, rearCycle: number): number {
  return commonDelta + frontCycle - rearCycle;
}

export function evidenceBox(evidence: ArmEvidence, radius: number): Box {
  return { x: evidence.at.x, y: evidence.at.y, half: radius };
}

export function targetBoxes(target: TargetBox, step: number): Point[] {
  const points: Point[] = [];
  const span = Math.max(1, Math.round(target.half * 2 / step));
  const actual = (target.half * 2) / span;
  for (let ix = 0; ix <= span; ix++) for (let iy = 0; iy <= span; iy++) {
    points.push({ x: target.x - target.half + ix * actual, y: target.y - target.half + iy * actual });
  }
  return points;
}
