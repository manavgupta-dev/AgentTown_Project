import type { MouseEvent } from 'react';
import { isoBoxFaces, isoFaceWindows, isWindowLit } from './cityGeometry';

export interface TooltipInfo {
  title: string;
  badge?: string;
  badgeTone?: 'emerald' | 'cyan' | 'amber' | 'rose' | 'slate';
  lines: string[];
}

export type HoverHandler = (info: TooltipInfo, e: MouseEvent) => void;

interface IsoBuildingProps {
  cx: number;
  cy: number;
  halfW: number;
  halfD: number;
  height: number;
  topColor: string;
  leftColor: string;
  rightColor: string;
  windowColor?: string;
  windowCols?: number;
  windowRows?: number;
  seed?: number;
  dimmed?: boolean;
  rooftopAccent?: 'cyan' | 'emerald' | 'amber' | 'solar' | 'none';
  strokeColor?: string;
  tooltip?: TooltipInfo;
  onHover?: HoverHandler;
  onLeave?: () => void;
}

export function IsoBuilding({
  cx,
  cy,
  halfW,
  halfD,
  height,
  topColor,
  leftColor,
  rightColor,
  windowColor = '#38bdf8',
  windowCols = 3,
  windowRows = 4,
  seed = 1,
  dimmed = false,
  rooftopAccent = 'none',
  strokeColor = 'rgba(148,163,184,0.22)',
  tooltip,
  onHover,
  onLeave,
}: IsoBuildingProps) {
  const faces = isoBoxFaces(cx, cy, halfW, halfD, height);
  const leftWins = isoFaceWindows(cx, cy, halfW, halfD, height, 'left', windowCols, windowRows);
  const rightWins = isoFaceWindows(cx, cy, halfW, halfD, height, 'right', windowCols, windowRows);
  const roofCenterY = cy - height;

  return (
    <g
      className={tooltip ? 'cursor-pointer' : undefined}
      onMouseMove={tooltip && onHover ? (e) => onHover(tooltip, e) : undefined}
      onMouseLeave={tooltip ? onLeave : undefined}
    >
      {/* Ground drop shadow */}
      <polygon points={faces.shadow} fill="rgba(2, 6, 23, 0.55)" />
      {/* Walls */}
      <polygon points={faces.left} fill={leftColor} stroke={strokeColor} strokeWidth={0.7} />
      <polygon points={faces.right} fill={rightColor} stroke={strokeColor} strokeWidth={0.7} />
      {/* Roof */}
      <polygon points={faces.top} fill={topColor} stroke={strokeColor} strokeWidth={0.8} />

      {/* Windows */}
      {leftWins.map((win, idx) => {
        const r = Math.floor(idx / windowCols);
        const c = idx % windowCols;
        const lit = !dimmed && isWindowLit(seed, r, c);
        return (
          <polygon
            key={win.key}
            points={win.points}
            fill={lit ? windowColor : '#0f172a'}
            opacity={lit ? 0.88 : 0.55}
          />
        );
      })}
      {rightWins.map((win, idx) => {
        const r = Math.floor(idx / windowCols);
        const c = idx % windowCols;
        const lit = !dimmed && isWindowLit(seed + 7, r, c);
        return (
          <polygon
            key={win.key}
            points={win.points}
            fill={lit ? windowColor : '#0f172a'}
            opacity={lit ? 0.68 : 0.58}
          />
        );
      })}

      {/* Rooftop architectural detail */}
      {rooftopAccent === 'cyan' && (
        <g>
          <ellipse cx={cx} cy={roofCenterY} rx={halfW * 0.45} ry={halfD * 0.22} fill="none" stroke="#22d3ee" strokeWidth={1.2} opacity={dimmed ? 0.15 : 0.65} />
          <line x1={cx} y1={roofCenterY} x2={cx} y2={roofCenterY - 14} stroke="#67e8f9" strokeWidth={1.4} opacity={dimmed ? 0.25 : 0.9} />
          <circle cx={cx} cy={roofCenterY - 15} r={2} fill={dimmed ? '#475569' : '#22d3ee'} />
        </g>
      )}
      {rooftopAccent === 'emerald' && (
        <rect
          x={cx - 6}
          y={roofCenterY - 4}
          width={12}
          height={6}
          rx={1.5}
          fill="#10b981"
          opacity={dimmed ? 0.2 : 0.75}
        />
      )}
      {rooftopAccent === 'amber' && (
        <circle cx={cx} cy={roofCenterY - 2} r={3} fill={dimmed ? '#475569' : '#fbbf24'} opacity={0.85} />
      )}
      {rooftopAccent === 'solar' && (
        <g opacity={dimmed ? 0.35 : 0.9}>
          <polygon
            points={`${cx - 12},${roofCenterY} ${cx},${roofCenterY - 6} ${cx + 12},${roofCenterY} ${cx},${roofCenterY + 6}`}
            fill="#0284c7"
            stroke="#38bdf8"
            strokeWidth={0.7}
          />
          <line x1={cx - 6} y1={roofCenterY - 3} x2={cx + 6} y2={roofCenterY + 3} stroke="#7dd3fc" strokeWidth={0.6} />
        </g>
      )}
    </g>
  );
}

/** Stylized 2.5D isometric tree cluster */
export function IsoTree({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return (
    <g transform={`translate(${x}, ${y}) scale(${scale})`}>
      <ellipse cx={2} cy={3} rx={7} ry={3.5} fill="rgba(2, 6, 23, 0.45)" />
      <rect x={-1.3} y={-6} width={2.6} height={8} rx={1} fill="#3f2e24" />
      <ellipse cx={0} cy={-9} rx={7.5} ry={5.5} fill="#065f46" />
      <ellipse cx={-2} cy={-12} rx={5.8} ry={4.5} fill="#059669" />
      <ellipse cx={1.5} cy={-14} rx={4} ry={3} fill="#34d399" opacity={0.75} />
    </g>
  );
}

/** Subtle glowing smart-city streetlight */
export function StreetLight({ x, y, dimmed = false }: { x: number; y: number; dimmed?: boolean }) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      {!dimmed && (
        <ellipse cx={0} cy={0} rx={8} ry={4} fill="#38bdf8" opacity={0.14} />
      )}
      <line x1={0} y1={0} x2={0} y2={-13} stroke="#475569" strokeWidth={1.2} />
      <circle cx={0} cy={-13.5} r={1.8} fill={dimmed ? '#334155' : '#bae6fd'} />
    </g>
  );
}

/** Decorative power substation / transformer & pylon */
export function PowerSubstation({
  cx,
  cy,
  blackout,
  backupActive,
  tooltip,
  onHover,
  onLeave,
}: {
  cx: number;
  cy: number;
  blackout: boolean;
  backupActive: boolean;
  tooltip: TooltipInfo;
  onHover: HoverHandler;
  onLeave: () => void;
}) {
  const glowColor = blackout && !backupActive ? '#fb7185' : backupActive ? '#34d399' : '#fbbf24';
  const mainUnit = isoBoxFaces(cx - 10, cy + 4, 15, 11, 16);
  const subUnit = isoBoxFaces(cx + 12, cy + 2, 10, 9, 11);

  return (
    <g
      className="cursor-pointer"
      onMouseMove={(e) => onHover(tooltip, e)}
      onMouseLeave={onLeave}
    >
      {/* Pad */}
      <polygon
        points={`${cx},${cy - 18} ${cx + 32},${cy - 2} ${cx},${cy + 14} ${cx - 32},${cy - 2}`}
        fill="#0f172a"
        stroke={glowColor}
        strokeWidth={1.2}
        strokeOpacity={0.55}
      />
      {/* Transformer block */}
      <polygon points={mainUnit.left} fill="#1e293b" stroke="#475569" strokeWidth={0.7} />
      <polygon points={mainUnit.right} fill="#0f172a" stroke="#475569" strokeWidth={0.7} />
      <polygon points={mainUnit.top} fill="#334155" stroke="#64748b" strokeWidth={0.7} />
      {/* Secondary unit */}
      <polygon points={subUnit.left} fill="#1e293b" stroke="#475569" strokeWidth={0.7} />
      <polygon points={subUnit.right} fill="#0f172a" stroke="#475569" strokeWidth={0.7} />
      <polygon points={subUnit.top} fill="#334155" stroke="#64748b" strokeWidth={0.7} />
      {/* Insulators / coil towers */}
      <line x1={cx - 14} y1={cy - 12} x2={cx - 14} y2={cy - 24} stroke="#94a3b8" strokeWidth={2} />
      <line x1={cx - 5} y1={cy - 10} x2={cx - 5} y2={cy - 22} stroke="#94a3b8" strokeWidth={2} />
      <circle
        cx={cx - 14}
        cy={cy - 25}
        r={3}
        fill={glowColor}
        className={blackout && !backupActive ? 'anim-blackout-flicker' : undefined}
      />
      <circle
        cx={cx - 5}
        cy={cy - 23}
        r={3}
        fill={glowColor}
        className={blackout && !backupActive ? 'anim-blackout-flicker' : undefined}
      />
      {/* High-voltage arc/bar */}
      <line x1={cx - 14} y1={cy - 25} x2={cx - 5} y2={cy - 23} stroke={glowColor} strokeWidth={1.2} opacity={0.85} />
      {/* Status pulse ring during crisis */}
      {(blackout || backupActive) && (
        <ellipse
          cx={cx}
          cy={cy - 2}
          rx={24}
          ry={12}
          fill="none"
          stroke={glowColor}
          strokeWidth={1.8}
          className="anim-beacon-pulse"
        />
      )}
      {/* Tiny lightning icon on roof */}
      <text x={cx + 12} y={cy - 9} textAnchor="middle" fill={glowColor} fontSize="11" fontWeight="700">
        ⚡
      </text>
    </g>
  );
}

/** Hero 2.5D Hospital Building with glowing medical cross & dynamic power/backup status */
export function HospitalBuilding({
  cx,
  cy,
  name,
  isDestination,
  isOutage,
  hasBackupPower,
  hideLabels = false,
  tooltip,
  onHover,
  onLeave,
}: {
  cx: number;
  cy: number;
  name: string;
  isDestination: boolean;
  isOutage: boolean;
  hasBackupPower: boolean;
  hideLabels?: boolean;
  tooltip: TooltipInfo;
  onHover: HoverHandler;
  onLeave: () => void;
}) {
  const tower = isoBoxFaces(cx, cy, 24, 20, 48);
  const wing = isoBoxFaces(cx - 24, cy + 8, 13, 12, 24);
  const leftWins = isoFaceWindows(cx, cy, 24, 20, 48, 'left', 3, 4);
  const rightWins = isoFaceWindows(cx, cy, 24, 20, 48, 'right', 3, 4);

  const statusColor = isOutage
    ? '#fb7185'
    : hasBackupPower
      ? '#fbbf24'
      : isDestination
        ? '#34d399'
        : '#38bdf8';

  const crossColor = isOutage ? '#fb7185' : hasBackupPower ? '#34d399' : '#f43f5e';
  const roofY = cy - 48;

  return (
    <g
      className="cursor-pointer"
      onMouseMove={(e) => onHover(tooltip, e)}
      onMouseLeave={onLeave}
    >
      {/* Campus glowing pad */}
      <ellipse
        cx={cx - 4}
        cy={cy + 6}
        rx={46}
        ry={23}
        fill={isOutage ? 'rgba(244,63,94,0.14)' : hasBackupPower ? 'rgba(251,191,36,0.16)' : isDestination ? 'rgba(16,185,129,0.22)' : 'rgba(14,165,233,0.12)'}
        stroke={statusColor}
        strokeWidth={isDestination || isOutage || hasBackupPower ? 1.8 : 1}
        strokeDasharray={isOutage ? '4 4' : undefined}
      />
      {(isDestination || isOutage || hasBackupPower) && (
        <ellipse
          cx={cx - 4}
          cy={cy + 6}
          rx={38}
          ry={19}
          fill="none"
          stroke={statusColor}
          strokeWidth={1.6}
          className="anim-beacon-pulse"
        />
      )}

      {/* Side medical wing */}
      <polygon points={wing.shadow} fill="rgba(2,6,23,0.45)" />
      <polygon points={wing.left} fill={isOutage ? '#1f2330' : '#334155'} stroke="rgba(148,163,184,0.3)" strokeWidth={0.7} />
      <polygon points={wing.right} fill={isOutage ? '#171b26' : '#1e293b'} stroke="rgba(148,163,184,0.3)" strokeWidth={0.7} />
      <polygon points={wing.top} fill={isOutage ? '#2a3040' : '#475569'} stroke="rgba(226,232,240,0.25)" strokeWidth={0.7} />

      {/* Main hospital tower */}
      <polygon points={tower.shadow} fill="rgba(2,6,23,0.55)" />
      <polygon points={tower.left} fill={isOutage ? '#2a2f3e' : '#f1f5f9'} stroke="rgba(148,163,184,0.45)" strokeWidth={0.9} opacity={isOutage ? 0.95 : 0.96} />
      <polygon points={tower.right} fill={isOutage ? '#1e222f' : '#cbd5e1'} stroke="rgba(148,163,184,0.45)" strokeWidth={0.9} />
      <polygon points={tower.top} fill={isOutage ? '#383f52' : '#f8fafc'} stroke="rgba(255,255,255,0.6)" strokeWidth={0.9} />

      {/* Hospital windows */}
      {leftWins.map((win, idx) => (
        <polygon
          key={win.key}
          points={win.points}
          fill={isOutage ? '#0b0f18' : '#0284c7'}
          opacity={isOutage ? 0.85 : 0.65 + (idx % 2) * 0.15}
          className={hasBackupPower && idx % 3 === 0 ? 'anim-blackout-flicker' : undefined}
        />
      ))}
      {rightWins.map((win) => (
        <polygon
          key={win.key}
          points={win.points}
          fill={isOutage ? '#090c14' : '#0369a1'}
          opacity={isOutage ? 0.85 : 0.58}
        />
      ))}

      {/* Rooftop glowing medical cross badge */}
      <g transform={`translate(${cx}, ${roofY - 2})`}>
        <ellipse
          cx={0}
          cy={1}
          rx={11}
          ry={5.5}
          fill={isOutage ? '#4c0519' : '#0f172a'}
          stroke={crossColor}
          strokeWidth={1.3}
          style={!isOutage ? { filter: `drop-shadow(0 0 6px ${crossColor})` } : undefined}
        />
        <path
          d="M -2,-1.5 h 4 v 2 h 3 v 2 h -3 v 2 h -4 v -2 h -3 v -2 h 3 z"
          fill={crossColor}
          className={isOutage ? 'anim-blackout-flicker' : undefined}
        />
      </g>

      {/* Upright glowing neon sign above roof */}
      <g transform={`translate(${cx}, ${roofY - 20})`}>
        <rect
          x={-11}
          y={-11}
          width={22}
          height={22}
          rx={5}
          fill={isOutage ? '#450a19' : '#082f49'}
          stroke={crossColor}
          strokeWidth={1.6}
          style={{ filter: `drop-shadow(0 0 8px ${crossColor})` }}
        />
        <rect x={-2.5} y={-7} width={5} height={14} rx={1} fill={crossColor} />
        <rect x={-7} y={-2.5} width={14} height={5} rx={1} fill={crossColor} />
      </g>

      {/* Name + dynamic status pill */}
      {!hideLabels && (
        <g transform={`translate(${cx}, ${roofY - 40})`}>
          <rect
            x={-48}
            y={-11}
            width={96}
            height={18}
            rx={9}
            fill="rgba(7, 11, 18, 0.9)"
            stroke={statusColor}
            strokeWidth={1}
          />
          <text
            y={1.5}
            textAnchor="middle"
            fill={isOutage ? '#fda4af' : hasBackupPower ? '#fde68a' : isDestination ? '#6ee7b7' : '#e2e8f0'}
            fontSize="9.5"
            fontWeight="700"
          >
            {name}
          </text>
        </g>
      )}

      {!hideLabels && (isOutage || hasBackupPower) && (
        <g transform={`translate(${cx}, ${cy + 30})`}>
          <rect
            x={-44}
            y={-8}
            width={88}
            height={15}
            rx={7.5}
            fill={isOutage ? 'rgba(136,19,55,0.92)' : 'rgba(6,78,59,0.92)'}
            stroke={isOutage ? '#fb7185' : '#34d399'}
            strokeWidth={0.9}
          />
          <text
            y={2.5}
            textAnchor="middle"
            fill={isOutage ? '#fecdd3' : '#a7f3d0'}
            fontSize="8.2"
            fontWeight="700"
            fontFamily="JetBrains Mono, monospace"
          >
            {isOutage ? 'NO BACKUP POWER' : 'BACKUP ACTIVE ⚡'}
          </text>
        </g>
      )}
    </g>
  );
}

/** Hero 2.5D Ambulance Station building at ambulance_base (A1) */
export function AmbulanceStation({
  cx,
  cy,
  junctionId,
  showId = true,
  hideLabels = false,
  tooltip,
  onHover,
  onLeave,
}: {
  cx: number;
  cy: number;
  junctionId: string;
  showId?: boolean;
  hideLabels?: boolean;
  tooltip: TooltipInfo;
  onHover: HoverHandler;
  onLeave: () => void;
}) {
  const depot = isoBoxFaces(cx, cy, 24, 18, 22);
  const bay = isoBoxFaces(cx + 12, cy + 8, 12, 10, 12);
  const roofY = cy - 22;

  return (
    <g
      className="cursor-pointer"
      onMouseMove={(e) => onHover(tooltip, e)}
      onMouseLeave={onLeave}
    >
      <ellipse
        cx={cx}
        cy={cy + 4}
        rx={38}
        ry={18}
        fill="rgba(56,189,248,0.14)"
        stroke="#38bdf8"
        strokeWidth={1.1}
        strokeOpacity={0.6}
      />
      <polygon points={depot.shadow} fill="rgba(2,6,23,0.5)" />
      <polygon points={depot.left} fill="#1e293b" stroke="#38bdf8" strokeWidth={0.7} strokeOpacity={0.5} />
      <polygon points={depot.right} fill="#0f172a" stroke="#38bdf8" strokeWidth={0.7} strokeOpacity={0.4} />
      <polygon points={depot.top} fill="#334155" stroke="#7dd3fc" strokeWidth={0.9} />
      {/* Garage bay */}
      <polygon points={bay.left} fill="#0c4a6e" stroke="#38bdf8" strokeWidth={0.7} />
      <polygon points={bay.right} fill="#082f49" stroke="#38bdf8" strokeWidth={0.7} />
      <polygon points={bay.top} fill="#1e3a5f" stroke="#7dd3fc" strokeWidth={0.7} />
      {/* Helipad / Station H circle */}
      <ellipse cx={cx - 4} cy={roofY} rx={11} ry={5.5} fill="#0c4a6e" stroke="#38bdf8" strokeWidth={1.1} />
      <text x={cx - 4} y={roofY + 2.5} textAnchor="middle" fill="#e0f2fe" fontSize="8" fontWeight="700" fontFamily="JetBrains Mono, monospace">
        EMS
      </text>
      {/* Badge */}
      {!hideLabels && (
        <g transform={`translate(${cx}, ${roofY - 18})`}>
          <rect x={-52} y={-9} width={104} height={17} rx={8.5} fill="rgba(7,11,18,0.9)" stroke="#38bdf8" strokeWidth={1} />
          <text y={2.5} textAnchor="middle" fill="#7dd3fc" fontSize="8.8" fontWeight="700">
            {showId ? `Ambulance Base (${junctionId})` : 'Ambulance Station'}
          </text>
        </g>
      )}
    </g>
  );
}

/** Red/white construction barricade rendered across closed roads */
export function RoadBarricade({ x, y, angleDeg }: { x: number; y: number; angleDeg: number }) {
  return (
    <g transform={`translate(${x}, ${y}) rotate(${angleDeg})`}>
      {/* Warning glow */}
      <ellipse cx={0} cy={0} rx={20} ry={10} fill="rgba(244,63,94,0.28)" />
      {/* Barricade rail perpendicular to road */}
      <g transform="rotate(90)">
        <rect x={-16} y={-4.5} width={32} height={9} rx={2} fill="#881337" stroke="#fda4af" strokeWidth={1.1} />
        <path d="M -12,-4.5 L -6,4.5 M -2,-4.5 L 4,4.5 M 8,-4.5 L 14,4.5" stroke="#ffffff" strokeWidth={3.2} />
        <circle cx={-13} cy={-7} r={2.6} fill="#fb7185" className="anim-siren-red" />
        <circle cx={13} cy={-7} r={2.6} fill="#fbbf24" className="anim-siren-blue" />
      </g>
    </g>
  );
}

/** Slightly brighter smart-city traffic signal mast placed near intersections */
export function TrafficSignal({
  x,
  y,
  state,
}: {
  x: number;
  y: number;
  state: 'green' | 'amber' | 'off';
}) {
  const glow =
    state === 'green' ? '#34d399' : state === 'amber' ? '#fbbf24' : '#fb7185';
  return (
    <g transform={`translate(${x}, ${y})`}>
      <line x1={0} y1={0} x2={0} y2={-16} stroke="#64748b" strokeWidth={1.6} />
      <rect x={-3.5} y={-23} width={7} height={11} rx={2} fill="#0f172a" stroke="#475569" strokeWidth={0.8} />
      <circle
        cx={0}
        cy={-20}
        r={1.6}
        fill={state === 'off' ? '#fb7185' : '#334155'}
        className={state === 'off' ? 'anim-blackout-flicker' : undefined}
      />
      <circle cx={0} cy={-16.5} r={1.6} fill={state === 'amber' ? '#fbbf24' : '#334155'} />
      <circle
        cx={0}
        cy={-13}
        r={1.8}
        fill={state === 'green' ? '#34d399' : '#1e293b'}
        style={state === 'green' ? { filter: `drop-shadow(0 0 5px ${glow})` } : undefined}
      />
    </g>
  );
}

/** Detailed simulated fire engine rotated along travel direction with amber/red beacon */
export function FireEngineSprite({
  x,
  y,
  angleDeg,
  suppressing = false,
}: {
  x: number;
  y: number;
  angleDeg: number;
  suppressing?: boolean;
}) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      <ellipse
        cx={0}
        cy={2}
        rx={21}
        ry={11}
        fill={suppressing ? 'rgba(56,189,248,0.28)' : 'rgba(249,115,22,0.34)'}
        className="anim-beacon-pulse"
      />
      <g transform={`rotate(${angleDeg})`}>
        {/* Headlight cone */}
        <polygon points="12,-3.5 32,-10 32,10 12,3.5" fill="rgba(254,243,199,0.26)" />
        {/* Shadow */}
        <rect x={-16} y={-6} width={31} height={15} rx={3.5} fill="rgba(2,6,23,0.62)" />
        {/* Crimson fire engine body */}
        <rect x={-15} y={-8} width={30} height={15} rx={3.5} fill="#dc2626" stroke="#fdba74" strokeWidth={1.3} />
        {/* Cab windshield */}
        <rect x={7} y={-5.8} width={5.8} height={10.6} rx={1.2} fill="#0ea5e9" opacity={0.9} />
        {/* White stripe */}
        <rect x={-14} y={-1.2} width={20} height={2.4} rx={0.5} fill="#fef3c7" opacity={0.95} />
        {/* Roof ladder rails */}
        <rect x={-13} y={-5} width={16} height={1.4} rx={0.4} fill="#e2e8f0" opacity={0.92} />
        <rect x={-13} y={3.4} width={16} height={1.4} rx={0.4} fill="#e2e8f0" opacity={0.92} />
        {/* Flashing amber/red beacon */}
        <circle cx={4.2} cy={-4} r={2.6} fill="#fb923c" className="anim-siren-red" />
        <circle cx={4.2} cy={3.4} r={2.6} fill="#fde047" className="anim-siren-blue" />
      </g>
    </g>
  );
}

/** Detailed simulated ambulance rotated along travel direction with flashing lights */
export function AmbulanceSprite({ x, y, angleDeg }: { x: number; y: number; angleDeg: number }) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      {/* Ground halo */}
      <ellipse cx={0} cy={2} rx={20} ry={11} fill="rgba(52,211,153,0.34)" className="anim-beacon-pulse" />
      <g transform={`rotate(${angleDeg})`}>
        {/* Headlight cone */}
        <polygon points="11,-3.5 32,-11 32,11 11,3.5" fill="rgba(224,242,254,0.32)" />
        {/* Shadow */}
        <rect x={-14} y={-6} width={28} height={14.5} rx={4} fill="rgba(2,6,23,0.6)" />
        {/* High-contrast white body */}
        <rect x={-13} y={-8} width={27} height={15} rx={4} fill="#ffffff" stroke="#10b981" strokeWidth={1.6} />
        {/* Windshield */}
        <rect x={5.5} y={-5.8} width={5.5} height={10.6} rx={1.3} fill="#0ea5e9" opacity={0.92} />
        {/* Red emergency stripe */}
        <rect x={-11} y={-1.4} width={14.5} height={2.8} rx={0.6} fill="#f43f5e" />
        {/* Medical cross on roof */}
        <rect x={-6} y={-4.6} width={2.3} height={9.2} fill="#f43f5e" />
        <rect x={-9.5} y={-1.15} width={9.2} height={2.3} fill="#f43f5e" />
        {/* Flashing emergency lightbar */}
        <circle cx={2.8} cy={-4} r={2.8} fill="#fb7185" className="anim-siren-red" />
        <circle cx={2.8} cy={3.4} r={2.8} fill="#38bdf8" className="anim-siren-blue" />
      </g>
    </g>
  );
}

/** Medical emergency / patient location marker anchored on a junction */
export function PatientEmergencyMarker({
  x,
  y,
  pickedUp,
  label = 'Patient Location',
  hideLabel = false,
  tooltip,
  onHover,
  onLeave,
}: {
  x: number;
  y: number;
  pickedUp: boolean;
  label?: string;
  hideLabel?: boolean;
  tooltip: TooltipInfo;
  onHover: HoverHandler;
  onLeave: () => void;
}) {
  const accent = pickedUp ? '#34d399' : '#fb7185';
  const fill = pickedUp ? 'rgba(6,78,59,0.92)' : 'rgba(136,19,55,0.92)';

  return (
    <g
      transform={`translate(${x}, ${y})`}
      className="cursor-pointer"
      onMouseMove={(e) => onHover(tooltip, e)}
      onMouseLeave={onLeave}
    >
      {/* Pulsing ring */}
      {!pickedUp && (
        <ellipse
          cx={0}
          cy={0}
          rx={22}
          ry={12}
          fill="none"
          stroke="#fb7185"
          strokeWidth={2}
          className="anim-beacon-pulse"
        />
      )}
      <ellipse
        cx={0}
        cy={0}
        rx={15}
        ry={8.5}
        fill={pickedUp ? 'rgba(16,185,129,0.2)' : 'rgba(244,63,94,0.28)'}
        stroke={accent}
        strokeWidth={1.6}
      />
      {/* Pin stem & head */}
      <line x1={0} y1={0} x2={0} y2={-18} stroke={accent} strokeWidth={2} />
      <circle
        cx={0}
        cy={-22}
        r={9}
        fill={fill}
        stroke={accent}
        strokeWidth={1.6}
        style={{ filter: `drop-shadow(0 0 8px ${accent})` }}
      />
      {pickedUp ? (
        <path
          d="M -4,-22 L -1,-19 L 4.5,-25"
          fill="none"
          stroke="#a7f3d0"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : (
        <text
          y={-18.5}
          textAnchor="middle"
          fill="#ffffff"
          fontSize="11"
          fontWeight="800"
        >
          !
        </text>
      )}
      {/* Floating label pill */}
      {!hideLabel && (
        <g transform="translate(0, -40)">
          <rect
            x={-48}
            y={-9}
            width={96}
            height={16}
            rx={8}
            fill="rgba(7,11,18,0.92)"
            stroke={accent}
            strokeWidth={1}
          />
          <text
            y={2}
            textAnchor="middle"
            fill={pickedUp ? '#6ee7b7' : '#fecdd3'}
            fontSize="8.3"
            fontWeight="700"
          >
            {pickedUp ? 'Patient Picked Up' : label}
          </text>
        </g>
      )}
    </g>
  );
}

/** Fire station facility prepared for the future Fire & Rescue Agent (infrastructure only). */
export function FireStation({
  cx,
  cy,
  label,
  tooltip,
  onHover,
  onLeave,
}: {
  cx: number;
  cy: number;
  label?: string;
  tooltip: TooltipInfo;
  onHover: HoverHandler;
  onLeave: () => void;
}) {
  const hall = isoBoxFaces(cx, cy, 17, 13, 18);
  const tower = isoBoxFaces(cx - 8, cy - 2, 7, 6, 28);
  return (
    <g
      className="cursor-pointer"
      onMouseMove={(e) => onHover(tooltip, e)}
      onMouseLeave={onLeave}
    >
      <ellipse cx={cx} cy={cy + 3} rx={26} ry={13} fill="rgba(244,63,94,0.12)" stroke="#fb7185" strokeWidth={0.9} strokeDasharray="3 3" opacity={0.75} />
      <polygon points={hall.shadow} fill="rgba(2,6,23,0.45)" />
      <polygon points={hall.left} fill="#7f1d1d" stroke="#fca5a5" strokeWidth={0.6} strokeOpacity={0.5} />
      <polygon points={hall.right} fill="#450a0a" stroke="#fca5a5" strokeWidth={0.6} strokeOpacity={0.4} />
      <polygon points={hall.top} fill="#991b1b" stroke="#fda4af" strokeWidth={0.7} />
      <polygon points={tower.left} fill="#991b1b" stroke="#fecdd3" strokeWidth={0.5} />
      <polygon points={tower.right} fill="#7f1d1d" stroke="#fecdd3" strokeWidth={0.5} />
      <polygon points={tower.top} fill="#ef4444" stroke="#fecdd3" strokeWidth={0.6} />
      <text x={cx + 2} y={cy - 13} textAnchor="middle" fill="#fee2e2" fontSize="6.8" fontWeight="800" fontFamily="JetBrains Mono, monospace">
        FD
      </text>
      {label && (
        <g transform={`translate(${cx}, ${cy - 36})`}>
          <rect x={-30} y={-7} width={60} height={13} rx={6.5} fill="rgba(7,11,18,0.9)" stroke="#fb7185" strokeWidth={0.8} strokeOpacity={0.8} />
          <text y={2} textAnchor="middle" fill="#fecdd3" fontSize="6.8" fontWeight="700">
            {label}
          </text>
        </g>
      )}
    </g>
  );
}

/** Waste management recycling/transfer facility linked to conflict corridors. */
export function WasteFacility({
  cx,
  cy,
  label,
  tooltip,
  onHover,
  onLeave,
}: {
  cx: number;
  cy: number;
  label?: string;
  tooltip: TooltipInfo;
  onHover: HoverHandler;
  onLeave: () => void;
}) {
  const depot = isoBoxFaces(cx, cy, 15, 11, 14);
  const silo = isoBoxFaces(cx + 10, cy + 1, 6, 6, 18);
  return (
    <g
      className="cursor-pointer"
      onMouseMove={(e) => onHover(tooltip, e)}
      onMouseLeave={onLeave}
    >
      <ellipse cx={cx} cy={cy + 2} rx={22} ry={11} fill="rgba(16,185,129,0.1)" stroke="#10b981" strokeWidth={0.85} opacity={0.75} />
      <polygon points={depot.shadow} fill="rgba(2,6,23,0.42)" />
      <polygon points={depot.left} fill="#065f46" stroke="#6ee7b7" strokeWidth={0.55} />
      <polygon points={depot.right} fill="#064e3b" stroke="#6ee7b7" strokeWidth={0.55} />
      <polygon points={depot.top} fill="#047857" stroke="#6ee7b7" strokeWidth={0.6} />
      <polygon points={silo.left} fill="#0f766e" stroke="#5eead4" strokeWidth={0.5} />
      <polygon points={silo.right} fill="#115e59" stroke="#5eead4" strokeWidth={0.5} />
      <polygon points={silo.top} fill="#14b8a6" stroke="#99f6e4" strokeWidth={0.55} />
      <text x={cx - 1} y={cy - 10} textAnchor="middle" fill="#d1fae5" fontSize="6.5" fontWeight="800" fontFamily="JetBrains Mono, monospace">
        W
      </text>
      {label && (
        <g transform={`translate(${cx}, ${cy - 26})`}>
          <rect x={-26} y={-6.5} width={52} height={12} rx={6} fill="rgba(7,11,18,0.88)" stroke="#10b981" strokeWidth={0.75} />
          <text y={2} textAnchor="middle" fill="#a7f3d0" fontSize="6.4" fontWeight="700">
            {label}
          </text>
        </g>
      )}
    </g>
  );
}

/** Waste collection truck indicator driven strictly by WasteAgent backend report */
export function WasteTruckSprite({
  x,
  y,
  cleared,
  tooltip,
  onHover,
  onLeave,
}: {
  x: number;
  y: number;
  cleared: boolean;
  tooltip: TooltipInfo;
  onHover: HoverHandler;
  onLeave: () => void;
}) {
  const accent = cleared ? '#34d399' : '#fbbf24';
  return (
    <g
      transform={`translate(${x}, ${y})`}
      className="cursor-pointer"
      onMouseMove={(e) => onHover(tooltip, e)}
      onMouseLeave={onLeave}
    >
      <ellipse cx={0} cy={3} rx={14} ry={7} fill={cleared ? 'rgba(16,185,129,0.22)' : 'rgba(245,158,11,0.28)'} />
      <rect x={-10} y={-6} width={20} height={11} rx={2.5} fill={cleared ? '#065f46' : '#78350f'} stroke={accent} strokeWidth={1.3} />
      <rect x={5} y={-4.5} width={4} height={8} rx={1} fill="#38bdf8" opacity={0.8} />
      <line x1={-7} y1={-3} x2={3} y2={-3} stroke={accent} strokeWidth={1} opacity={0.7} />
      <line x1={-7} y1={2} x2={3} y2={2} stroke={accent} strokeWidth={1} opacity={0.7} />
      <g transform="translate(0, -16)">
        <rect
          x={-28}
          y={-7}
          width={56}
          height={13}
          rx={6.5}
          fill="rgba(7,11,18,0.92)"
          stroke={accent}
          strokeWidth={0.9}
        />
        <text y={2} textAnchor="middle" fill={accent} fontSize="7.4" fontWeight="700" fontFamily="JetBrains Mono, monospace">
          {cleared ? 'TRUCK CLEARED' : 'TRUCK BLOCK'}
        </text>
      </g>
    </g>
  );
}
