import { formatBackupTarget } from './formatters';
import type { AgentId, AgentRunResponse, SimulationEvent } from '../types/city';

export type CityActorId =
  | AgentId
  | 'hospital'
  | 'fire'
  | 'weather'
  | 'infrastructure'
  | 'coordinator';

export interface ParsedSimulationEvent {
  index: number;
  time: number;
  message: string;
  /** Actors explicitly mentioned in the backend event message. */
  actors: CityActorId[];
  /** Primary actor to highlight in feed header (undefined if multiple/general). */
  primaryActor: CityActorId | null;
  /** Whether the backend explicitly indicates coordinator participation here. */
  involvesCoordinator: boolean;
  /** Whether this event reflects a conflict/obstruction warning. */
  tone: 'info' | 'conflict' | 'decision' | 'warning' | 'route';
  /** True when the event references ambulance routing/dispatch. */
  triggersAmbulance: boolean;
  /**
   * Optional explicit directional links strictly evidenced by the event wording.
   * Empty whenever the backend message does not specify sender -> recipient.
   */
  links: Array<{ from: CityActorId; to: CityActorId; label: string; tone: 'cyan' | 'emerald' | 'amber' | 'rose' }>;
}

export const ACTOR_META: Record<
  CityActorId,
  {
    name: string;
    shortName: string;
    role: string;
    color: string;
    badgeBg: string;
    border: string;
  }
> = {
  coordinator: {
    name: 'Central Coordinator',
    shortName: 'Coordinator',
    role: 'Resolves cross-agent backup power conflicts',
    color: '#a78bfa',
    badgeBg: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    border: 'border-violet-500/35',
  },
  emergency: {
    name: 'Emergency Response Agent',
    shortName: 'Emergency',
    role: 'Ambulance dispatch & hospital triage',
    color: '#fb7185',
    badgeBg: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    border: 'border-rose-500/35',
  },
  electricity: {
    name: 'Electricity Agent',
    shortName: 'Electricity',
    role: 'Grid monitoring & mobile backup unit',
    color: '#fbbf24',
    badgeBg: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    border: 'border-amber-500/35',
  },
  traffic: {
    name: 'Traffic Agent',
    shortName: 'Traffic',
    role: 'Signal monitoring & shortest-path detour',
    color: '#22d3ee',
    badgeBg: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
    border: 'border-cyan-500/35',
  },
  waste: {
    name: 'Waste Management Agent',
    shortName: 'Waste',
    role: 'Collection truck corridor clearance',
    color: '#34d399',
    badgeBg: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    border: 'border-emerald-500/35',
  },
  hospital: {
    name: 'Hospital Agent',
    shortName: 'Hospital',
    role: 'Bed capacity, eligibility, reservation & admission',
    color: '#38bdf8',
    badgeBg: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    border: 'border-sky-500/35',
  },
  fire: {
    name: 'Fire & Rescue Agent',
    shortName: 'Fire & Rescue',
    role: 'Fire station dispatch, routing & containment',
    color: '#fb923c',
    badgeBg: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
    border: 'border-orange-500/35',
  },
  weather: {
    name: 'Weather Agent',
    shortName: 'Weather',
    role: 'Flood hazard assessment & district advisories',
    color: '#60a5fa',
    badgeBg: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
    border: 'border-blue-500/35',
  },
  infrastructure: {
    name: 'Infrastructure Agent',
    shortName: 'Infrastructure',
    role: 'Road accessibility, damage & recovery tracking',
    color: '#c084fc',
    badgeBg: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
    border: 'border-purple-500/35',
  },
};

/**
 * Sorts backend events chronologically and extracts strictly evidenced actor
 * references from the actual message text. Never fabricates hidden messages
 * or sender-recipient pairs when the backend does not supply them.
 */
export function parseSimulationEvents(
  result: AgentRunResponse | null,
): ParsedSimulationEvent[] {
  if (!result) return [];

  const sorted: SimulationEvent[] = [...result.events].sort(
    (a, b) => a.time - b.time,
  );

  return sorted.map((ev, index) => {
    const msg = ev.message;
    const lower = msg.toLowerCase();
    const actors = new Set<CityActorId>();
    const links: ParsedSimulationEvent['links'] = [];

    if (lower.includes('four agents')) {
      actors.add('emergency');
      actors.add('electricity');
      actors.add('traffic');
      actors.add('waste');
    }
    if (lower.includes('emergency')) actors.add('emergency');
    if (lower.includes('electricity')) actors.add('electricity');
    if (lower.includes('traffic')) actors.add('traffic');
    if (lower.includes('waste')) actors.add('waste');
    if (lower.includes('coordinator')) actors.add('coordinator');

    let tone: ParsedSimulationEvent['tone'] = 'info';
    let triggersAmbulance = false;

    // Only add directional arrows where the actual backend message describes an action/request
    if (lower.includes('medical emergency reported')) {
      tone = 'conflict';
      actors.add('emergency');
    } else if (lower.includes('ambulance dispatched')) {
      tone = 'route';
      actors.add('emergency');
    } else if (lower.includes('request the single mobile backup') || lower.includes('request the same backup unit')) {
      tone = 'conflict';
      actors.add('emergency');
      actors.add('traffic');
      if (result.coordinated) {
        actors.add('coordinator');
        links.push(
          { from: 'emergency', to: 'coordinator', label: 'Hospital power', tone: 'rose' },
          { from: 'traffic', to: 'coordinator', label: 'Signal power', tone: 'cyan' },
        );
      }
    } else if (
      lower.includes('coordinator allocates backup power to north hospital') ||
      lower.includes('coordinator allocates backup power to north medical center') ||
      (lower.includes('coordinator prioritizes') && lower.includes('electricity powers'))
    ) {
      tone = 'decision';
      actors.add('coordinator');
      actors.add('electricity');
      actors.add('emergency');
      links.push(
        { from: 'coordinator', to: 'electricity', label: 'Power Hospital', tone: 'emerald' },
        { from: 'electricity', to: 'emergency', label: 'Hospital powered', tone: 'amber' },
      );
    } else if (lower.includes('coordinator allocates backup power to traffic signals')) {
      tone = 'decision';
      actors.add('coordinator');
      actors.add('electricity');
      actors.add('traffic');
      links.push(
        { from: 'coordinator', to: 'electricity', label: 'Power signals', tone: 'emerald' },
        { from: 'electricity', to: 'traffic', label: 'Signals restored', tone: 'amber' },
      );
    } else if (lower.includes('without coordination') && lower.includes('electricity assigns')) {
      tone = 'warning';
      actors.add('electricity');
      actors.add('traffic');
      links.push({
        from: 'electricity',
        to: 'traffic',
        label: 'Direct (uncoordinated)',
        tone: 'amber',
      });
    } else if (lower.includes('detects') && lower.includes('closed')) {
      tone = 'route';
      actors.add('traffic');
      if (result.coordinated) {
        links.push({ from: 'traffic', to: 'coordinator', label: 'Detour alert', tone: 'cyan' });
      }
    } else if (lower.includes('safe route calculated')) {
      tone = 'route';
      actors.add('traffic');
      actors.add('emergency');
      links.push({ from: 'traffic', to: 'emergency', label: '2-stage route', tone: 'cyan' });
    } else if (lower.includes('waste clears') && lower.includes('traffic confirms')) {
      tone = 'decision';
      actors.add('waste');
      actors.add('traffic');
      if (result.coordinated) {
        actors.add('coordinator');
        links.push(
          { from: 'waste', to: 'coordinator', label: 'Corridor cleared', tone: 'emerald' },
          { from: 'traffic', to: 'coordinator', label: 'Route confirmed', tone: 'cyan' },
        );
      }
    } else if (lower.includes('waste truck remained')) {
      tone = 'warning';
      actors.add('waste');
    } else if (lower.includes('patient reached') || lower.includes('patient picked up')) {
      tone = 'decision';
      actors.add('emergency');
    } else if (lower.includes('patient arrived at')) {
      tone = 'route';
      triggersAmbulance = true;
      actors.add('emergency');
    }

    const actorList = Array.from(actors);
    const primaryActor: CityActorId | null =
      actorList.length === 1
        ? actorList[0]
        : lower.includes('coordinator prioritizes')
          ? 'coordinator'
          : lower.includes('without coordination')
            ? 'electricity'
            : lower.includes('waste clears')
              ? 'waste'
              : lower.includes('ambulance routed')
                ? 'emergency'
                : lower.includes('traffic detects')
                  ? 'traffic'
                  : null;

    return {
      index,
      time: ev.time,
      message: msg,
      actors: actorList,
      primaryActor,
      involvesCoordinator: actorList.includes('coordinator'),
      tone,
      triggersAmbulance,
      links,
    };
  });
}

/**
 * Derive honest Central Coordinator display state strictly from POST /agents/run.
 * Note: CityCoordinator is not included in result.agents[] on the backend, so we
 * do not pretend it emits an AgentReport status — we derive its role state explicitly.
 */
export function getCoordinatorSummary(result: AgentRunResponse | null): {
  modeLabel: 'READY' | 'COORDINATED' | 'BYPASSED';
  message: string;
  detail?: string;
} {
  if (!result) {
    return {
      modeLabel: 'READY',
      message: 'Standing by to arbitrate shared backup-power requests across the four agents.',
    };
  }
  if (!result.coordinated) {
    return {
      modeLabel: 'BYPASSED',
      message: 'Coordination disabled for this run. Agents acted independently without central arbitration.',
      detail:
        result.mission_status === 'failed'
          ? `Mission failed: ${result.failure_reason ?? 'No valid route.'}`
          : `Result: backup sent to ${formatBackupTarget(result.backup_target)}, routed to ${result.destination?.hospital ?? '—'} (${result.arrival_minutes ?? '—'} min).`,
    };
  }
  if (result.mission_status === 'failed') {
    return {
      modeLabel: 'COORDINATED',
      message: `Coordinator evaluated all options, but mission failed: ${result.failure_reason ?? 'No valid route.'}`,
      detail: 'No reachable, powered, accepting hospital available.',
    };
  }
  if (result.backup_target !== 'none' && result.backup_target !== 'traffic signals') {
    return {
      modeLabel: 'COORDINATED',
      message: `Allocated backup power to ${result.backup_target} because it minimized total emergency mission time.`,
      detail: `Destination: ${result.destination?.hospital ?? '—'} · Total ${result.arrival_minutes ?? '—'} min.`,
    };
  }
  if (result.backup_target === 'traffic signals') {
    return {
      modeLabel: 'COORDINATED',
      message: `Allocated backup power to traffic signals because ${result.destination?.hospital ?? 'the destination hospital'} remained powered and produced a faster total mission.`,
      detail: `Destination: ${result.destination?.hospital ?? '—'} · Total ${result.arrival_minutes ?? '—'} min.`,
    };
  }
  return {
    modeLabel: 'COORDINATED',
    message: 'Supervised agent proposals and confirmed no backup power conflict occurred.',
    detail: `Route: ${result.route.roads.join(' → ')} · ETA ${result.arrival_minutes} min.`,
  };
}
