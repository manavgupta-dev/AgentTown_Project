import { BedDouble, CheckCircle2, HeartPulse, Hospital, ZapOff } from 'lucide-react';
import type { MissionPhase } from '../../hooks/useMissionPlayback';
import { cn } from '../../utils/cn';
import type {
  AgentRunResponse,
  HospitalBedPoolState,
  HospitalResourceState,
  RequiredBedPool,
} from '../../types/city';

interface HospitalResourcesPanelProps {
  initialHospitals: HospitalResourceState[];
  result: AgentRunResponse | null;
  /** Shared mission playback phase — keeps reservation/admission strictly synced with ambulance arrival. */
  missionPhase?: MissionPhase;
  advanced?: boolean;
}

function PoolBar({
  label,
  pool,
  highlighted,
}: {
  label: string;
  pool: HospitalBedPoolState;
  highlighted: boolean;
}) {
  const pct = Math.min(100, Math.max(0, pool.utilization_pct));
  const barColor =
    pool.available === 0
      ? 'bg-rose-500'
      : pct >= 75
        ? 'bg-amber-400'
        : 'bg-emerald-400';

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[10.5px]">
        <span
          className={cn(
            'font-medium',
            highlighted ? 'text-cyan-200' : 'text-slate-400',
          )}
        >
          {label}
          {highlighted ? ' ★' : ''}
        </span>
        <span className="font-mono text-slate-300">
          {pool.occupied}/{pool.total}
          {pool.reserved > 0 ? ` (+${pool.reserved} res)` : ''} ·{' '}
          <strong className={pool.available === 0 ? 'text-rose-300' : 'text-emerald-300'}>
            {pool.available} open
          </strong>
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
        <div
          className={cn('h-full rounded-full transition-all duration-300', barColor)}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

/** Derive visual bed pool snapshot synced to shared playback (no duplicate timer!). */
function projectHospitalStates(
  initialHospitals: HospitalResourceState[],
  result: AgentRunResponse | null,
  phase: MissionPhase,
): {
  hospitals: HospitalResourceState[];
  displayStatus: 'baseline' | 'evaluating' | 'reserved' | 'admitted' | 'rejected';
  caption: string;
} {
  if (!result) {
    return {
      hospitals: initialHospitals,
      displayStatus: 'baseline',
      caption: 'Baseline illustrative capacities (general & ICU pools are independent)',
    };
  }
  const reqPool: RequiredBedPool = result.required_resource ?? 'general';
  const initList =
    result.hospital_states_initial && result.hospital_states_initial.length > 0
      ? result.hospital_states_initial
      : initialHospitals;
  const finalList =
    result.hospital_states_final && result.hospital_states_final.length > 0
      ? result.hospital_states_final
      : initList;

  if (result.mission_status === 'failed') {
    return {
      hospitals: initList,
      displayStatus: 'rejected',
      caption: `Admission rejected · no ${reqPool.toUpperCase()} bed consumed (${result.failure_reason ?? 'ineligible'})`,
    };
  }

  // Strictly defer occupied admission increment until ambulance finishes parking ('arrived')
  if (phase === 'arrived') {
    return {
      hospitals: finalList,
      displayStatus: 'admitted',
      caption: `Post-admission state · ${result.patient_severity?.toUpperCase() ?? 'URGENT'} patient admitted (${reqPool.toUpperCase()} pool)`,
    };
  }

  if (phase === 'to_hospital' || phase === 'entering_hospital') {
    const destJunc = result.destination?.junction;
    const reservedView = initList.map((h) => {
      if (h.junction !== destJunc) return h;
      const pool = h[reqPool];
      const nextReserved = pool.reserved + 1;
      const nextAvail = Math.max(0, pool.total - pool.occupied - nextReserved);
      const nextPct =
        pool.total > 0 ? ((pool.occupied + nextReserved) / pool.total) * 100 : 100;
      return {
        ...h,
        [reqPool]: {
          ...pool,
          reserved: nextReserved,
          available: nextAvail,
          utilization_pct: Math.round(nextPct * 10) / 10,
        },
      };
    });
    return {
      hospitals: reservedView,
      displayStatus: 'reserved',
      caption:
        phase === 'entering_hospital'
          ? `Entering hospital · 1 ${reqPool.toUpperCase()} bed held for incoming patient`
          : `In transit · 1 ${reqPool.toUpperCase()} bed reserved at ${result.destination?.hospital ?? 'hospital'}`,
    };
  }

  return {
    hospitals: initList,
    displayStatus: 'evaluating',
    caption: `Evaluating ${reqPool.toUpperCase()} capacity before hospital reservation`,
  };
}

/**
 * Compact Hospital Resources panel strictly synced to shared useMissionPlayback.
 * Never reveals completed admission before the ambulance parks at the hospital entrance.
 */
export function HospitalResourcesPanel({
  initialHospitals,
  result,
  missionPhase = 'idle',
  advanced = false,
}: HospitalResourcesPanelProps) {
  const { hospitals, displayStatus, caption } = projectHospitalStates(
    initialHospitals,
    result,
    missionPhase,
  );

  if (hospitals.length === 0) return null;

  const selectedJunction =
    result?.mission_status === 'succeeded' ? result.destination?.junction : null;
  const requiredPool = result?.required_resource ?? 'general';
  const reservation = result?.reservation;

  const agentLine = !result?.hospital_agent
    ? null
    : displayStatus === 'admitted'
      ? result.hospital_agent.message
      : displayStatus === 'rejected'
        ? result.hospital_agent.message
        : displayStatus === 'reserved'
          ? `Reserved 1 ${requiredPool.toUpperCase()} bed at ${result.destination?.hospital ?? 'destination'}; awaiting arrival for admission.`
          : `Evaluating hospital power, admission status, and ${requiredPool.toUpperCase()} bed availability…`;

  return (
    <section className="glass-panel rounded-2xl p-3.5">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-sky-500/30 bg-sky-500/15 text-sky-300">
            <Hospital className="h-3.5 w-3.5" />
          </div>
          <div>
            <h2 className="text-[13px] font-semibold text-white">
              Hospital Resources &amp; Bed Capacity
            </h2>
            <p className="text-[10.5px] text-slate-400">{caption}</p>
          </div>
        </div>

        {reservation && displayStatus !== 'baseline' && (
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold',
              displayStatus === 'admitted'
                ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-200'
                : displayStatus === 'reserved'
                  ? 'border-cyan-500/35 bg-cyan-500/15 text-cyan-200'
                  : displayStatus === 'rejected'
                    ? 'border-rose-500/35 bg-rose-500/15 text-rose-200'
                    : 'border-amber-500/35 bg-amber-500/15 text-amber-200',
            )}
          >
            {displayStatus === 'admitted' ? (
              <CheckCircle2 className="h-3 w-3" />
            ) : (
              <BedDouble className="h-3 w-3" />
            )}
            Reservation: {displayStatus.toUpperCase()}
            {reservation.hospital_name ? ` · ${reservation.hospital_name}` : ''}
          </span>
        )}
      </div>

      {agentLine && (
        <div className="mb-2.5 flex items-center gap-2 rounded-lg border border-slate-800/80 bg-slate-950/60 px-2.5 py-1.5 text-[11px] text-slate-200">
          <HeartPulse className="h-3.5 w-3.5 shrink-0 text-sky-300" />
          <span>
            <strong className="text-white">Hospital Agent:</strong> {agentLine}
          </span>
        </div>
      )}

      <div
        className={cn(
          'grid grid-cols-1 gap-2.5',
          hospitals.length >= 3 ? 'md:grid-cols-3' : 'md:grid-cols-2',
        )}
      >
        {hospitals.map((h) => {
          const isSelected = selectedJunction === h.junction;
          const ev = result?.hospital_evaluations?.find(
            (x) => x.junction === h.junction,
          );
          const badgeText = !h.powered
            ? 'Power Out'
            : h.admission_suspended
              ? 'Full / Diverting'
              : h.status_badge === 'full'
                ? 'Full'
                : h.status_badge === 'limited'
                  ? 'Limited'
                  : 'Available';

          return (
            <article
              key={h.id}
              className={cn(
                'rounded-xl border p-2.5 transition',
                isSelected
                  ? 'border-cyan-400/55 bg-cyan-500/8 ring-1 ring-cyan-400/25'
                  : !h.powered || h.admission_suspended
                    ? 'border-rose-500/30 bg-rose-950/20'
                    : 'border-slate-800/80 bg-slate-900/50',
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-[11.5px] font-bold text-white">
                    {h.name}
                    <span className="ml-1 font-mono text-[9.5px] font-normal text-slate-400">
                      ({h.junction})
                    </span>
                  </p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-[9.5px] text-slate-400">
                    {!h.powered ? (
                      <span className="inline-flex items-center gap-1 text-rose-300">
                        <ZapOff className="h-2.5 w-2.5" /> Unpowered
                      </span>
                    ) : h.backup_assigned ? (
                      <span className="text-amber-300">Backup Power Active</span>
                    ) : (
                      <span>Grid Online</span>
                    )}
                    {isSelected && (
                      <span className="rounded bg-cyan-500/20 px-1 py-0.2 font-semibold text-cyan-200">
                        Selected
                      </span>
                    )}
                  </p>
                </div>
                <span
                  className={cn(
                    'shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-bold',
                    !h.powered || h.admission_suspended || h.status_badge === 'full'
                      ? 'border-rose-500/35 bg-rose-500/15 text-rose-200'
                      : h.status_badge === 'limited'
                        ? 'border-amber-500/35 bg-amber-500/15 text-amber-200'
                        : 'border-emerald-500/35 bg-emerald-500/15 text-emerald-200',
                  )}
                >
                  {badgeText}
                </span>
              </div>

              <div className="mt-2 space-y-1.5">
                <PoolBar
                  label="General Beds"
                  pool={h.general}
                  highlighted={Boolean(result && requiredPool === 'general')}
                />
                <PoolBar
                  label="ICU Beds"
                  pool={h.icu}
                  highlighted={Boolean(result && requiredPool === 'icu')}
                />
              </div>

              {advanced && ev && !ev.eligible && ev.reason_text && (
                <p className="mt-2 rounded-lg border border-rose-500/25 bg-rose-950/35 px-2 py-1 text-[9.5px] leading-snug text-rose-200">
                  Rejected ({ev.reason_code}): {ev.reason_text}
                </p>
              )}
              {advanced && ev && ev.eligible && ev.travel_minutes != null && (
                <p className="mt-1.5 font-mono text-[9.5px] text-slate-400">
                  Eligible · Stage 2 travel: {ev.travel_minutes} min
                </p>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
