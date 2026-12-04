export type Species = 'electron' | 'positron' | 'alpha';
export type SourceMode = Species | 'mixed';
export type FieldLayout = 'uniform' | 'split' | 'off';
export type Charge = 'negative' | 'positive' | 'unclear';

export interface Point { x: number; y: number }
export interface SourceConfig { mode: SourceMode; count: number; energy: number; spread: number; seed: number }
export interface FieldConfig { layout: FieldLayout; strength: number; split: number }
export interface DetectorConfig { threshold: number; resolution: number; exposure: number }
export interface Experiment { source: SourceConfig; field: FieldConfig; detector: DetectorConfig }
export interface Particle {
  id: number; species: Species; position: Point; angle: number; momentum: number; emitted: number
}
export interface TrackPoint extends Point { time: number; signal: number }
export interface Trajectory { particle: Particle; points: TrackPoint[] }
export interface Hit extends TrackPoint { key: string; merged: number }
export interface Detection {
  id: string; points: Hit[]; charge: Charge; confidence: number; radius: number | null; merged: number
}
export interface Mark { id: string; hitKey: string; at: Point; time: number; text: string; configKey: string }

export type ArmSide = 'front' | 'rear';
export interface TargetBox { x: number; y: number; half: number }
export interface ArmEvidence {
  id: string; arm: ArmSide; hitKey: string; at: Point; time: number;
  contested: boolean; lockedOut: boolean; merged: number;
}
export interface ScatteringStudy {
  version: 1;
  target: TargetBox;
  boxRadius: number;
  threshold: number;
  evidence: ArmEvidence[];
}
export interface Trial { version: 1; id: string; title: string; created: string; experiment: Experiment; time: number; marks: Mark[]; count: number; study?: ScatteringStudy | null }
