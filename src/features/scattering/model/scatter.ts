import { distance } from '../../../shared/geometry';
import type { ArmEvidence, ArmSide, Hit, Point, ScatteringStudy } from '../../../shared/types';
import type { ScatterVerdict } from '../lib/analyze';

export type ScatterTool = 'off' | 'target' | 'front' | 'rear';

export const DEFAULT_BOX_RADIUS = 9;
export const DEFAULT_THRESHOLD = 30;
export const EVIDENCE_PICK_LIMIT = 26;

export const verdictLabels: Record<Exclude<ScatterVerdict, 'incomplete'>, string> = {
  above: '确定超过阈值',
  below: '确定不超过阈值',
  ambiguous: '仍有歧义',
};

export function toDegrees(rad: number): number {
  return rad * 180 / Math.PI;
}

export function nearestHit(hits: Hit[], point: Point): Hit | undefined {
  let best: Hit | undefined;
  let score = EVIDENCE_PICK_LIMIT;
  for (const hit of hits) {
    const value = distance(hit, point);
    if (value < score) { score = value; best = hit; }
  }
  return best;
}

/**
 * 判定命中点是否可被邻近粒子竞争：
 * 属于另一重建轨迹、与已选证据不同轨，或本身是多粒子重叠点时视为可竞争。
 */
export function isContested(hit: Hit, ownTrack: Hit[] | undefined, mergedTracks: boolean): boolean {
  if (hit.merged > 1) return true;
  if (!ownTrack) return mergedTracks;
  return !ownTrack.some(point => point.key === hit.key);
}

export function makeEvidence(hit: Hit, arm: ArmSide, contested: boolean): ArmEvidence {
  return {
    id: crypto.randomUUID(),
    arm,
    hitKey: hit.key,
    at: { x: hit.x, y: hit.y },
    time: hit.time,
    contested,
    lockedOut: false,
    merged: hit.merged,
  };
}

export function addEvidence(study: ScatteringStudy, evidence: ArmEvidence): ScatteringStudy {
  if (study.evidence.some(item => item.hitKey === evidence.hitKey)) return study;
  return { ...study, evidence: [...study.evidence, evidence] };
}

export function emptyStudy(target: Point, boxRadius: number, threshold: number): ScatteringStudy {
  return { version: 1, target: { x: target.x, y: target.y, half: 34 }, boxRadius, threshold, evidence: [] };
}

/** 清除已不存在的命中点对应的证据（切换实验配置后保持回放一致） */
export function pruneEvidence(study: ScatteringStudy, hits: Hit[]): ScatteringStudy {
  const keys = new Set(hits.map(hit => hit.key));
  const evidence = study.evidence.filter(item => keys.has(item.hitKey));
  return evidence.length === study.evidence.length ? study : { ...study, evidence };
}
