import { useMemo, useRef, useState } from 'react';
import { Atom, CircleDot, PanelLeft } from 'lucide-react';
import type { Experiment, Mark, Point, ScatteringStudy, Trial } from '../shared/types';
import { DURATION } from '../shared/geometry';
import { experimentKey } from '../shared/configKey';
import { emitParticles, initialSource, SourcePanel } from '../features/source';
import { FieldPanel, initialField, simulate } from '../features/field';
import { Chamber, DetectorPanel, initialDetector, observe, visibleHits } from '../features/imaging';
import { EventsPanel, filterEvents, initialFilter, nearestEvent, reconstruct } from '../features/events';
import {
  ScatterPanel, analyzeScattering, addEvidence, DEFAULT_BOX_RADIUS, DEFAULT_THRESHOLD,
  emptyStudy, isContested, makeEvidence, nearestHit, pruneEvidence,
  type ScatterTool,
} from '../features/scattering';
import { importTrial, makeTrial, RecordsPanel, readTrials, writeTrials } from '../features/records';
import { useClock } from './useClock';
import { Transport } from './Transport';

const initial: Experiment = { source: initialSource, field: initialField, detector: initialDetector };

export function App() {
  const [experiment, setExperiment] = useState(initial);
  const [filter, setFilter] = useState(initialFilter);
  const [selected, setSelected] = useState('');
  const [marks, setMarks] = useState<Mark[]>([]);
  const [grid, setGrid] = useState(true);
  const [reconstructed, setReconstructed] = useState(true);
  const [library, setLibrary] = useState(readTrials);
  const [scatterTool, setScatterTool] = useState<ScatterTool>('off');
  const [study, setStudy] = useState<ScatteringStudy | null>(null);
  const [notice, setNotice] = useState('');
  const [dragAnchor, setDragAnchor] = useState<Point | null>(null);
  const noticeTimer = useRef<number | undefined>(undefined);
  const clock = useClock();

  const particles = useMemo(() => emitParticles(experiment.source), [experiment.source]);
  const trajectories = useMemo(() => simulate(particles, experiment.field), [particles, experiment.field]);
  const plate = useMemo(() => observe(trajectories, experiment.detector, experiment.source.seed), [trajectories, experiment.detector, experiment.source.seed]);
  const hits = useMemo(() => visibleHits(plate, clock.time, experiment.detector), [plate, clock.time, experiment.detector]);
  const events = useMemo(() => reconstruct(hits, experiment.field), [hits, experiment.field]);
  const active = filterEvents(events, filter);
  const chosen = active.find(event => event.id === selected);
  const key = experimentKey(experiment);
  const currentMarks = marks.filter(mark => mark.configKey === key);
  const hitKeys = new Set(hits.map(hit => hit.key));
  const visibleMarks = currentMarks.filter(mark => hitKeys.has(mark.hitKey));

  const liveStudy = useMemo(() => study ? pruneEvidence(study, hits) : null, [study, hits]);
  const scatterResult = useMemo(() => liveStudy ? analyzeScattering(liveStudy) : null, [liveStudy]);
  const scatterOverlay = useMemo(() => liveStudy && scatterResult ? {
    study: liveStudy, result: scatterResult, tool: scatterTool,
    dragRect: dragAnchor ? liveStudy.target : null,
  } : null, [liveStudy, scatterResult, scatterTool, dragAnchor]);

  function flash(text: string) {
    setNotice(text);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(''), 2600);
  }

  function changeExperiment<K extends keyof Experiment>(part: K, value: Experiment[K]) {
    setExperiment(previous => ({ ...previous, [part]: value }));
    setSelected('');
    setStudy(null);
    setScatterTool('off');
  }
  function updateLibrary(trial: Trial, message: string) {
    const trials = [trial, ...library.trials.filter(item => item.id !== trial.id)].slice(0, 15);
    try { writeTrials(trials); }
    catch { message = '本地存储空间不足，本次记录可下载'; }
    setLibrary({ trials, message });
  }
  function openTrial(trial: Trial) {
    clock.pause();
    clock.seek(trial.time);
    setExperiment(trial.experiment);
    setMarks(trial.marks);
    setSelected('');
    setFilter(initialFilter);
    setStudy(trial.study ? structuredClone(trial.study) : null);
    setScatterTool(trial.study ? 'target' : 'off');
    setLibrary(current => ({ ...current, message: `已恢复 ${trial.title}` }));
  }
  function markEvent(text: string) {
    if (!chosen || clock.running) return;
    const hit = chosen.points[Math.floor(chosen.points.length / 2)];
    setMarks(current => [...current.slice(-99), { id: crypto.randomUUID(), hitKey: hit.key,
      at: { x: hit.x, y: hit.y }, time: clock.time, text, configKey: key }]);
  }

  function beginTarget(point: Point) {
    setDragAnchor(point);
    setStudy(current => current
      ? { ...current, target: { ...current.target, x: point.x, y: point.y, half: 4 } }
      : emptyStudy(point, DEFAULT_BOX_RADIUS, DEFAULT_THRESHOLD));
  }
  function dragTarget(point: Point) {
    if (!dragAnchor) return;
    const half = Math.max(6, Math.abs(point.x - dragAnchor.x), Math.abs(point.y - dragAnchor.y));
    setStudy(current => current ? { ...current, target: { x: dragAnchor.x, y: dragAnchor.y, half } } : current);
  }
  function endTarget() {
    setDragAnchor(null);
    setScatterTool(current => current === 'target' ? 'front' : current);
  }
  function pickEvidence(point: Point) {
    if (!liveStudy || (scatterTool !== 'front' && scatterTool !== 'rear')) return;
    const hit = nearestHit(hits, point);
    if (!hit) { flash('附近没有可用命中点，调大采样像元或在该臂另选一处命中点'); return; }
    if (liveStudy?.evidence.some(item => item.hitKey === hit.key)) { flash('该命中点已在观测证据中，同一证据不能重复选取'); return; }
    const ownTrack = events.find(event => event.points.some(trackHit => trackHit.key === hit.key));
    const evidence = makeEvidence(hit, scatterTool, isContested(hit, ownTrack?.points, hit.merged > 1));
    setStudy(current => current ? addEvidence(current, evidence) : current);
  }

  return <main className="lab">
    <header className="topbar">
      <div className="brand"><div className="brand-icon"><Atom size={25}/></div><div><span className="edition mono">CLOUD CHAMBER / 020</span><h1>云室粒子轨迹实验台</h1></div></div>
      <div className="stage-state mono"><CircleDot size={12}/> {clock.running ? '采集中' : '已暂停'}</div>
    </header>
    <div className="workbench">
      <aside className="controls" aria-label="实验设置">
        <div className="column-heading"><PanelLeft size={14}/> 实验设置</div>
        <SourcePanel value={experiment.source} change={value => changeExperiment('source', value)}/>
        <FieldPanel value={experiment.field} change={value => changeExperiment('field', value)}/>
        <DetectorPanel value={experiment.detector} change={value => changeExperiment('detector', value)}/>
      </aside>
      <div className="stage">
        <Chamber
          hits={hits} detections={active} selected={chosen?.id ?? ''} time={clock.time} field={experiment.field}
          marks={visibleMarks} grid={grid} reconstructed={reconstructed}
          scatter={scatterOverlay} tool={scatterTool}
          switchGrid={() => setGrid(!grid)} switchView={() => setReconstructed(!reconstructed)}
          pick={point => setSelected(nearestEvent(active, point))}
          beginTarget={beginTarget} dragTarget={dragTarget} endTarget={endTarget} pickEvidence={pickEvidence}/>
        {notice && <p className="scatter-notice" role="status">{notice}</p>}
        <Transport time={clock.time} running={clock.running} toggle={clock.toggle} reset={() => { clock.pause(); clock.seek(0); setSelected(''); }} seek={time => { clock.pause(); clock.seek(time); }} step={() => clock.seek(Math.min(DURATION, clock.time + 1 / 16))}/>
      </div>
      <aside className="analysis" aria-label="分析与记录">
        <EventsPanel events={active} total={events.length} chosen={chosen} filter={filter} paused={!clock.running} marks={currentMarks} change={setFilter} select={setSelected} mark={markEvent} removeMark={id => setMarks(current => current.filter(mark => mark.id !== id))}/>
        <ScatterPanel
          tool={scatterTool} study={liveStudy} result={scatterResult} paused={!clock.running}
          setTool={setScatterTool}
          update={patch => setStudy(current => current ? { ...current, ...patch } : current)}
          resizeTarget={half => setStudy(current => current ? { ...current, target: { ...current.target, half } } : current)}
          toggleLock={id => setStudy(current => current ? {
            ...current,
            evidence: current.evidence.map(item => item.id === id ? { ...item, lockedOut: !item.lockedOut } : item),
          } : current)}
          removeEvidence={id => setStudy(current => current ? { ...current, evidence: current.evidence.filter(item => item.id !== id) } : current)}
          reset={() => { setStudy(null); setScatterTool('off'); }}/>
        <RecordsPanel trials={library.trials} status={library.message} open={openTrial}
          save={title => updateLibrary(makeTrial(title || `实验 ${new Date().toLocaleTimeString('zh-CN')}`, experiment, clock.time, currentMarks, events.length, liveStudy), '实验已保存')}
          read={file => { void importTrial(file).then(trial => updateLibrary(trial, '记录已导入')).catch(error => setLibrary(current => ({ ...current, message: error.message }))); }}/>
      </aside>
    </div>
    <footer className="footer mono"><span>JDK-020 / 合成二维观测</span><span>磁感应强度 T · 长度 mm · 时间 s · 角度 °</span></footer>
  </main>;
}
