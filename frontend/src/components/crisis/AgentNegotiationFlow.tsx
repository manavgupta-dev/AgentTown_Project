import {
  Ambulance,
  CloudRain,
  Flame,
  Hospital,
  Network,
  Recycle,
  TrafficCone,
  Wrench,
  Zap,
} from 'lucide-react';
import { cn } from '../../utils/cn';
import {
  ACTOR_META,
  type CityActorId,
  type ParsedSimulationEvent,
} from '../../utils/simulationEvents';
import type { AgentRunResponse } from '../../types/city';

interface AgentNegotiationFlowProps {
  result: AgentRunResponse | null;
  activeEvent: ParsedSimulationEvent | null;
  selectedActor: CityActorId | 'all';
  onSelectActor: (actor: CityActorId | 'all') => void;
}

const NODE_POSITIONS: Record<CityActorId, { x: number; y: number }> = {
  coordinator: { x: 260, y: 150 },
  emergency: { x: 86, y: 58 },
  electricity: { x: 434, y: 58 },
  traffic: { x: 86, y: 150 },
  waste: { x: 434, y: 150 },
  hospital: { x: 260, y: 36 },
  fire: { x: 112, y: 248 },
  weather: { x: 260, y: 264 },
  infrastructure: { x: 408, y: 248 },
};

const SPOKE_AGENTS: CityActorId[] = [
  'emergency',
  'electricity',
  'traffic',
  'waste',
  'hospital',
  'fire',
  'weather',
  'infrastructure',
];

const LINK_COLOR: Record<'cyan' | 'emerald' | 'amber' | 'rose', string> = {
  cyan: '#22d3ee',
  emerald: '#34d399',
  amber: '#fbbf24',
  rose: '#fb7185',
};

function ActorGlyph({ id }: { id: CityActorId }) {
  const cls = 'h-4 w-4';
  switch (id) {
    case 'coordinator':
      return <Network className={cls} />;
    case 'emergency':
      return <Ambulance className={cls} />;
    case 'electricity':
      return <Zap className={cls} />;
    case 'traffic':
      return <TrafficCone className={cls} />;
    case 'waste':
      return <Recycle className={cls} />;
    case 'hospital':
      return <Hospital className={cls} />;
    case 'fire':
      return <Flame className={cls} />;
    case 'weather':
      return <CloudRain className={cls} />;
    case 'infrastructure':
      return <Wrench className={cls} />;
  }
}

/**
 * Interactive SVG hub-and-spoke negotiation diagram centered on CityCoordinator.
 * Displays ONLY connections evidenced by actual backend events[] strings.
 */
export function AgentNegotiationFlow({
  result,
  activeEvent,
  selectedActor,
  onSelectActor,
}: AgentNegotiationFlowProps) {
  const coordinated = result?.coordinated ?? true;
  const highlightedActors = new Set<CityActorId>(activeEvent?.actors ?? []);
  const activeLinks = activeEvent?.links ?? [];

  return (
    <div className="glass-panel flex flex-col rounded-2xl p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-white">
            Agent Negotiation Network
          </h2>
          <p className="text-xs text-slate-400">
            Event-driven interactions from <code className="font-mono text-cyan-300">events[]</code> · not live LLM calls
          </p>
        </div>
        {result && (
          <span
            className={cn(
              'rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold',
              coordinated
                ? 'border-violet-500/35 bg-violet-500/15 text-violet-300'
                : 'border-amber-500/35 bg-amber-500/15 text-amber-300',
            )}
          >
            {coordinated ? 'COORDINATOR ACTIVE' : 'COORDINATOR BYPASSED'}
          </span>
        )}
      </div>

      {/* SVG Network */}
      <div className="relative overflow-hidden rounded-xl border border-slate-800/80 bg-[radial-gradient(circle_at_50%_50%,rgba(139,92,246,0.08),rgba(7,11,18,0.95)_70%)]">
        <svg
          viewBox="0 0 520 300"
          className="h-auto w-full"
          role="img"
          aria-label="Central Coordinator and four operational agents negotiation diagram"
        >
          <defs>
            {(['cyan', 'emerald', 'amber', 'rose'] as const).map((tone) => (
              <marker
                key={tone}
                id={`arrow-${tone}`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={LINK_COLOR[tone]} />
              </marker>
            ))}
          </defs>

          {/* Base structural spokes (subtle) */}
          {SPOKE_AGENTS.map((agentId) => {
            const from = NODE_POSITIONS[agentId];
            const to = NODE_POSITIONS.coordinator;
            const bypassed = result !== null && !coordinated;
            return (
              <line
                key={`spoke-${agentId}`}
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                stroke={bypassed ? '#334155' : 'rgba(100,116,139,0.35)'}
                strokeWidth={1.3}
                strokeDasharray={bypassed ? '3 6' : '4 4'}
                opacity={bypassed ? 0.35 : 0.7}
              />
            );
          })}

          {/* Active directional links derived from current replay event */}
          {activeLinks.map((link, idx) => {
            const a = NODE_POSITIONS[link.from];
            const b = NODE_POSITIONS[link.to];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const len = Math.hypot(dx, dy);
            const ux = dx / len;
            const uy = dy / len;
            const x1 = a.x + ux * 36;
            const y1 = a.y + uy * 26;
            const x2 = b.x - ux * 38;
            const y2 = b.y - uy * 28;
            const mx = (x1 + x2) / 2;
            const my = (y1 + y2) / 2 - (idx % 2 === 0 ? 11 : -13);
            const stroke = LINK_COLOR[link.tone];

            return (
              <g key={`${link.from}-${link.to}-${idx}`}>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={stroke}
                  strokeWidth={2.5}
                  strokeDasharray="6 5"
                  className="anim-route-dash"
                  markerEnd={`url(#arrow-${link.tone})`}
                  style={{ filter: `drop-shadow(0 0 6px ${stroke})` }}
                />
                <g transform={`translate(${mx}, ${my})`}>
                  <rect
                    x={-50}
                    y={-8.5}
                    width={100}
                    height={16}
                    rx={8}
                    fill="rgba(7,11,18,0.94)"
                    stroke={stroke}
                    strokeWidth={0.9}
                  />
                  <text
                    y={2.5}
                    textAnchor="middle"
                    fill={stroke}
                    fontSize="8"
                    fontWeight="600"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {link.label}
                  </text>
                </g>
              </g>
            );
          })}

          {/* Independent mode visual bypass notice inside graph */}
          {result && !coordinated && (
            <g transform="translate(260, 198)">
              <rect
                x={-76}
                y={-9}
                width={152}
                height={18}
                rx={9}
                fill="rgba(120,53,15,0.82)"
                stroke="#fbbf24"
                strokeWidth={0.9}
              />
              <text
                y={3}
                textAnchor="middle"
                fill="#fde68a"
                fontSize="8"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                NO CENTRAL ARBITRATION
              </text>
            </g>
          )}
        </svg>

        {/* Interactive HTML Node Buttons positioned over SVG coordinates */}
        {(Object.keys(NODE_POSITIONS) as CityActorId[]).map((id) => {
          const pos = NODE_POSITIONS[id];
          const meta = ACTOR_META[id];
          const isCoord = id === 'coordinator';
          const isHighlighted = highlightedActors.has(id);
          const isSelected = selectedActor === id;
          const isBypassed = isCoord && result !== null && !coordinated;

          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectActor(isSelected ? 'all' : id)}
              style={{
                left: `${(pos.x / 520) * 100}%`,
                top: `${(pos.y / 300) * 100}%`,
              }}
              className={cn(
                'absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1 rounded-xl border px-3 py-2 backdrop-blur transition-all duration-200',
                isCoord ? 'min-w-[116px]' : 'min-w-[96px]',
                isBypassed
                  ? 'border-amber-500/35 bg-slate-950/90 opacity-65'
                  : isHighlighted || isSelected
                    ? 'scale-105 bg-slate-900/95 text-white shadow-lg'
                    : 'border-slate-700/80 bg-slate-950/85 text-slate-300 hover:border-slate-500',
              )}
              title={`Filter communication feed by ${meta.name}`}
            >
              <span
                className="flex h-7 w-7 items-center justify-center rounded-lg border"
                style={{
                  borderColor: isBypassed ? '#64748b' : `${meta.color}55`,
                  backgroundColor: isBypassed ? 'rgba(30,41,59,0.5)' : `${meta.color}20`,
                  color: isBypassed ? '#94a3b8' : meta.color,
                  boxShadow: isHighlighted && !isBypassed ? `0 0 14px ${meta.color}66` : undefined,
                }}
              >
                <ActorGlyph id={id} />
              </span>
              <span className="text-[11px] font-semibold leading-none text-white">
                {meta.shortName}
              </span>
              {isHighlighted && (
                <span
                  className="h-1.5 w-1.5 animate-pulse rounded-full"
                  style={{ backgroundColor: meta.color }}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Active Event Caption */}
      <div className="mt-3 rounded-xl border border-slate-800/80 bg-slate-950/60 px-3.5 py-2.5 text-xs">
        {activeEvent ? (
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 shrink-0 rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-300">
              T+{String(activeEvent.time).padStart(2, '0')}s
            </span>
            <div className="min-w-0">
              <p className="text-slate-200">{activeEvent.message}</p>
              <p className="mt-1 text-[10px] text-slate-500">
                Participants mentioned:{' '}
                {activeEvent.actors.length > 0
                  ? activeEvent.actors.map((a) => ACTOR_META[a].shortName).join(', ')
                  : 'General observation'}
                {activeEvent.links.length === 0 &&
                  ' · Backend did not specify sender → recipient'}
              </p>
            </div>
          </div>
        ) : (
          <p className="text-slate-500">
            Run a simulation to visualize real backend events and click any node to filter the communication feed.
          </p>
        )}
      </div>
    </div>
  );
}
