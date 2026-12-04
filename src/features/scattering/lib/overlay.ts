import { HEIGHT, WIDTH } from '../../../shared/geometry';
import type { ScatteringStudy } from '../../../shared/types';
import type { ScatteringResult, Witness } from './analyze';
import { toDegrees } from '../model/scatter';

const ARM_COLORS = { front: '#7fc7ff', rear: '#ffd479' };
const TARGET_COLOR = '#ff9d76';
const LOCKED_COLOR = '#ff6f91';
const RAY_LENGTH = 150;

export interface ScatterOverlay {
  study: ScatteringStudy;
  result: ScatteringResult;
  tool: string;
  dragRect?: { x: number; y: number; half: number } | null;
}

function square(ctx: CanvasRenderingContext2D, x: number, y: number, half: number) {
  ctx.strokeRect(x - half, y - half, half * 2, half * 2);
}

function drawWitnessRay(ctx: CanvasRenderingContext2D, witness: Witness, heading: 'front' | 'rear', color: string, dash: number[]) {
  const angle = witness[heading];
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  ctx.strokeStyle = color;
  ctx.setLineDash(dash);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(witness.vertex.x, witness.vertex.y);
  ctx.lineTo(witness.vertex.x + dx * RAY_LENGTH, witness.vertex.y + dy * RAY_LENGTH);
  ctx.stroke();
  ctx.setLineDash([]);
}

export function drawScatterOverlay(ctx: CanvasRenderingContext2D, overlay: ScatterOverlay) {
  const { study, result } = overlay;
  const { target } = study;

  if (overlay.dragRect) {
    const rect = overlay.dragRect;
    ctx.strokeStyle = TARGET_COLOR;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 5]);
    ctx.fillStyle = 'rgba(255,157,118,0.08)';
    ctx.fillRect(rect.x - rect.half, rect.y - rect.half, rect.half * 2, rect.half * 2);
    ctx.strokeRect(rect.x - rect.half, rect.y - rect.half, rect.half * 2, rect.half * 2);
    ctx.setLineDash([]);
  }

  // 薄靶区域
  ctx.strokeStyle = TARGET_COLOR;
  ctx.lineWidth = 2;
  ctx.setLineDash([11, 7]);
  ctx.fillStyle = 'rgba(255,157,118,0.10)';
  ctx.fillRect(target.x - target.half, target.y - target.half, target.half * 2, target.half * 2);
  ctx.strokeRect(target.x - target.half, target.y - target.half, target.half * 2, target.half * 2);
  ctx.setLineDash([]);
  ctx.fillStyle = TARGET_COLOR;
  ctx.font = '12px "IBM Plex Mono",monospace';
  ctx.fillText('薄靶', target.x - target.half, Math.max(14, target.y - target.half - 7));

  // 证据盒：可竞争点菱形虚框，锁定干扰点红叉
  for (const item of study.evidence) {
    const color = item.lockedOut ? LOCKED_COLOR : ARM_COLORS[item.arm];
    ctx.strokeStyle = color;
    ctx.lineWidth = item.contested ? 1.4 : 2;
    ctx.globalAlpha = item.lockedOut ? .55 : .95;
    if (item.contested && !item.lockedOut) ctx.setLineDash([5, 4]);
    square(ctx, item.at.x, item.at.y, study.boxRadius);
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(item.at.x, item.at.y, 2.6, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    if (item.lockedOut) {
      ctx.strokeStyle = LOCKED_COLOR;
      ctx.lineWidth = 2;
      const s = 6;
      ctx.beginPath();
      ctx.moveTo(item.at.x - s, item.at.y - s); ctx.lineTo(item.at.x + s, item.at.y + s);
      ctx.moveTo(item.at.x + s, item.at.y - s); ctx.lineTo(item.at.x - s, item.at.y + s);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // 达到区间端点的两条证据线（每个端点一对前后臂射线）
  if (result.minWitness && result.maxWitness) {
    drawWitnessRay(ctx, result.minWitness, 'front', ARM_COLORS.front, [7, 5]);
    drawWitnessRay(ctx, result.minWitness, 'rear', ARM_COLORS.rear, [7, 5]);
    drawWitnessRay(ctx, result.maxWitness, 'front', ARM_COLORS.front, [2, 4]);
    drawWitnessRay(ctx, result.maxWitness, 'rear', ARM_COLORS.rear, [2, 4]);
    for (const witness of [result.minWitness, result.maxWitness]) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(witness.vertex.x, witness.vertex.y, 5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // 界限见证信息卡：先收集文字行再按行数自适应高度，避免内容裁切
  const panelW = 248;
  interface CardLine { text: string; color: string; font: string }
  const lines: CardLine[] = [];
  const mono = '12px "IBM Plex Mono",monospace';
  const sub = '11px "Source Sans 3","PingFang SC",sans-serif';
  if (result.verdict === 'incomplete') {
    lines.push({ text: '交会未成立', color: LOCKED_COLOR, font: mono });
    lines.push({ text: result.reason || '证据不足', color: '#8fb3a4', font: sub });
  } else {
    const verdictColor = result.verdict === 'above' ? '#8ff0c8' : result.verdict === 'below' ? '#9cc8ff' : '#ffd479';
    lines.push({ text: `判定：${verdictText(result.verdict)}`, color: verdictColor, font: mono });
    lines.push({ text: `散射角区间 ${toDegrees(result.min ?? 0).toFixed(1)}° – ${toDegrees(result.max ?? 0).toFixed(1)}°`, color: '#d7ece2', font: mono });
    lines.push({ text: `阈值 ${result.threshold}° · 可行分配 ${result.feasibleAssignments} · 交会点 ${result.vertexCount}`, color: '#8fb3a4', font: sub });
    lines.push({ text: result.consistentVertex ? '✓ 两端点共用同一靶内交会点' : '✗ 两端点交会点不同', color: result.consistentVertex ? '#8fb3a4' : LOCKED_COLOR, font: sub });
    lines.push({ text: result.consistentAssignment ? '✓ 两端点共用同一证据分配' : '✗ 两端点证据分配不同', color: result.consistentAssignment ? '#8fb3a4' : LOCKED_COLOR, font: sub });
    if (result.naive) {
      lines.push(result.naiveCrossesThreshold
        ? { text: `⚠ 臂极值直减会虚构跨阈 ${toDegrees(result.naive.low).toFixed(1)}–${toDegrees(result.naive.high).toFixed(1)}°`, color: LOCKED_COLOR, font: sub }
        : { text: `臂极值直减对照 ${toDegrees(result.naive.low).toFixed(1)}–${toDegrees(result.naive.high).toFixed(1)}°（已核对）`, color: '#6f9889', font: sub });
    }
  }
  const panelH = 16 + lines.length * 17 + 8;
  const px = WIDTH - panelW - 12, py = HEIGHT - panelH - 12;
  ctx.fillStyle = 'rgba(8,24,19,0.9)';
  ctx.strokeStyle = 'rgba(127,199,255,0.45)';
  ctx.lineWidth = 1;
  ctx.fillRect(px, py, panelW, panelH);
  ctx.strokeRect(px, py, panelW, panelH);
  let lineY = py + 22;
  for (const card of lines) {
    ctx.font = card.font;
    ctx.fillStyle = card.color;
    ctx.fillText(card.text, px + 12, lineY, panelW - 24);
    lineY += 17;
  }
}

function verdictText(verdict: string): string {
  if (verdict === 'above') return '确定超过阈值';
  if (verdict === 'below') return '确定不超过阈值';
  return '仍有歧义';
}
