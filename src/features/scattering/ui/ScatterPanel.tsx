import { Lock, RotateCcw, Spline, Trash2, Unlock } from 'lucide-react';
import type { ArmSide, ScatteringStudy } from '../../../shared/types';
import { seconds } from '../../../shared/numbers';
import type { ScatteringResult } from '../lib/analyze';
import { toDegrees, type ScatterTool, verdictLabels } from '../model/scatter';

interface Props {
  tool: ScatterTool;
  study: ScatteringStudy | null;
  result: ScatteringResult | null;
  paused: boolean;
  setTool: (tool: ScatterTool) => void;
  update: (patch: Partial<ScatteringStudy>) => void;
  resizeTarget: (half: number) => void;
  toggleLock: (id: string) => void;
  removeEvidence: (id: string) => void;
  reset: () => void;
}

const tools: { id: ScatterTool; label: string; hint: string }[] = [
  { id: 'target', label: '框薄靶', hint: '在成像图上拖出靶区' },
  { id: 'front', label: '前侧臂', hint: '点选前侧可用命中点' },
  { id: 'rear', label: '后侧臂', hint: '点选后侧可用命中点' },
];

export function ScatterPanel({ tool, study, result, paused, setTool, update, resizeTarget, toggleLock, removeEvidence, reset }: Props) {
  return <section className="section scatter" aria-label="散射角度分析">
    <h2><Spline size={17}/> 散射角度分析
      {study && <button className="icon" title="清除本次分析" aria-label="清除散射分析" onClick={reset}><Trash2 size={15}/></button>}
    </h2>
    {!paused && <p className="empty">暂停采集后才能框定靶区与选取观测臂</p>}
    <div className="segment scatter-tools" aria-label="散射分析工具">
      {tools.map(item => <button type="button" key={item.id} title={item.hint} aria-pressed={tool === item.id}
        disabled={!paused} onClick={() => setTool(item.id)}>{item.label}</button>)}
    </div>

    {!study ? <p className="empty">选择「框薄靶」并在图上拖出薄靶区域，再于两侧各选至少一个命中点作为观测臂。</p> : <>
      <label className="range-label"><span>靶区半径 <output>{study.target.half.toFixed(0)} px</output></span>
        <input aria-label="靶区半径" type="range" min="14" max="90" step="1" value={study.target.half}
          onChange={e => resizeTarget(+e.target.value)}/></label>
      <label className="range-label"><span>证据误差盒半径 <output>{study.boxRadius} px</output></span>
        <input aria-label="证据误差盒半径" type="range" min="4" max="26" step="1" value={study.boxRadius}
          onChange={e => update({ boxRadius: +e.target.value })}/></label>
      <label className="range-label"><span>散射阈值 <output>{study.threshold}°</output></span>
        <input aria-label="散射阈值" type="range" min="5" max="120" step="1" value={study.threshold}
          onChange={e => update({ threshold: +e.target.value })}/></label>

      <div className="arm-blocks">
        <ArmBlock side="front" study={study}/>
        <ArmBlock side="rear" study={study}/>
      </div>

      {result && <div className={`scatter-verdict ${result.verdict}`} data-testid="scatter-verdict">
        {result.verdict === 'incomplete' ? <p className="verdict-line">交会未成立 · {result.reason}</p> : <>
          <p className="verdict-line"><strong>{verdictLabels[result.verdict]}</strong>
            <span className="mono">{toDegrees(result.min ?? 0).toFixed(1)}° – {toDegrees(result.max ?? 0).toFixed(1)}°</span></p>
          <p className="verdict-sub">阈值 {result.threshold}° · 可行证据分配 {result.feasibleAssignments} 组 · 靶内交会点 {result.vertexCount} 个</p>
          <ul className="witness-checks">
            <li className={result.consistentVertex ? 'ok' : 'bad'}>{result.consistentVertex ? '✓' : '✗'} 两个角度端点共用同一靶内交会点</li>
            <li className={result.consistentAssignment ? 'ok' : 'bad'}>{result.consistentAssignment ? '✓' : '✗'} 两个角度端点共用同一观测证据分配</li>
            {result.naive && <li className={result.naiveCrossesThreshold ? 'bad' : 'ok'}>{result.naiveCrossesThreshold ? '⚠' : '✓'}
              两臂方向极值直减 {toDegrees(result.naive.low).toFixed(1)}–{toDegrees(result.naive.high).toFixed(1)}°
              {result.naiveCrossesThreshold ? '，会凭空造出跨阈值事件' : '，未越过阈值'}</li>}
          </ul>
        </>}
      </div>}

      {study.evidence.length > 0 && <ul className="evidence-list" aria-label="观测证据列表">
        {study.evidence.map(item => <li key={item.id} className={item.lockedOut ? 'locked' : ''}>
          <i className={`arm-tag ${item.arm}`}/>
          <span><strong>{item.arm === 'front' ? '前侧' : '后侧'} · t {seconds(item.time)}</strong>
            <small>{item.contested ? '可竞争观察' : '确定证据'}{item.merged > 1 ? ` · ${item.merged} 重叠` : ''}</small></span>
          <button className="icon" title={item.lockedOut ? '解除干扰锁定' : '锁死为干扰样点'}
            aria-pressed={item.lockedOut} aria-label={`${item.lockedOut ? '解除' : '锁定'}证据 ${item.hitKey}`}
            onClick={() => toggleLock(item.id)}>{item.lockedOut ? <Unlock size={13}/> : <Lock size={13}/>}</button>
          <button className="icon" title="移除证据" aria-label={`移除证据 ${item.hitKey}`} onClick={() => removeEvidence(item.id)}><RotateCcw size={13}/></button>
        </li>)}
      </ul>}
      <p className="scatter-note">普通曲率筛选与事件列表保持独立可用；锁定干扰样点后区间会同步收窄。</p>
    </>}
  </section>;
}

function ArmBlock({ side, study }: { side: ArmSide; study: ScatteringStudy }) {
  const items = study.evidence.filter(item => item.arm === side);
  const active = items.filter(item => !item.lockedOut).length;
  const contested = items.filter(item => item.contested && !item.lockedOut).length;
  return <div className={`arm-block ${side}`}>
    <b>{side === 'front' ? '前侧观测臂' : '后侧观测臂'}</b>
    <small>{active} 有效 · {contested} 可竞争 · 漏采允许跨间隙选点</small>
  </div>;
}
