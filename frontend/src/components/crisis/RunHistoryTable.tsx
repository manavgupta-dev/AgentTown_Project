import { History, Trash2 } from 'lucide-react';
import { cn } from '../../utils/cn';
import { formatBackupTarget } from '../../utils/formatters';

export interface RunHistoryEntry {
  id: string;
  profileLabel: string;
  scenarioLabel: string;
  patientSeverity?: string;
  coordinated: boolean;
  missionStatus?: 'succeeded' | 'failed';
  arrivalMinutes: number | null;
  hospital: string;
  backupTarget: string;
  timestamp: string;
}

interface RunHistoryTableProps {
  entries: RunHistoryEntry[];
  onClear: () => void;
}

/**
 * Lightweight session-only history table displayed inside Advanced Mode.
 * Stored purely in React state (no database or backend modification).
 */
export function RunHistoryTable({ entries, onClear }: RunHistoryTableProps) {
  return (
    <section className="glass-panel rounded-2xl p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-cyan-300" />
          <div>
            <h2 className="text-sm font-semibold text-white">
              Session Run History
            </h2>
            <p className="text-xs text-slate-400">
              Recorded simulations in this browser session ({entries.length})
            </p>
          </div>
        </div>
        {entries.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-rose-500/40 hover:text-rose-200"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear History
          </button>
        )}
      </div>

      {entries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 py-8 text-center text-xs text-slate-500">
          No runs recorded yet. Run a simulation or compare both modes to populate history.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-800/80">
          <table className="w-full min-w-[620px] text-left text-xs">
            <thead className="bg-slate-950/80 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-2.5">City</th>
                <th className="px-4 py-2.5">Scenario</th>
                <th className="px-4 py-2.5">Severity</th>
                <th className="px-4 py-2.5">Mode</th>
                <th className="px-4 py-2.5">Arrival Time</th>
                <th className="px-4 py-2.5">Destination Hospital</th>
                <th className="px-4 py-2.5">Backup Power</th>
                <th className="px-4 py-2.5 text-right">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 bg-slate-900/30">
              {entries.map((entry) => (
                <tr key={entry.id} className="hover:bg-slate-800/40">
                  <td className="px-4 py-2.5">
                    <span
                      className={cn(
                        'inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                        entry.profileLabel === 'Expanded'
                          ? 'border-cyan-500/35 bg-cyan-500/15 text-cyan-300'
                          : 'border-slate-600/70 bg-slate-800/80 text-slate-300',
                      )}
                    >
                      {entry.profileLabel}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 font-medium text-slate-200">
                    {entry.scenarioLabel}
                  </td>
                  <td className="px-4 py-2.5 capitalize text-slate-300">
                    {entry.patientSeverity ?? 'urgent'}
                  </td>
                  <td className="px-4 py-2.5">
                    <span
                      className={cn(
                        'inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold',
                        entry.coordinated
                          ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-600/70 bg-slate-800 text-slate-300',
                      )}
                    >
                      {entry.coordinated ? 'Coordinated' : 'Independent'}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 font-mono font-semibold text-white">
                    {entry.missionStatus === 'failed' || entry.arrivalMinutes === null ? (
                      <span className="text-rose-300">Failed</span>
                    ) : (
                      `${entry.arrivalMinutes} min`
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-slate-300">{entry.hospital}</td>
                  <td className="px-4 py-2.5 text-slate-300">
                    {formatBackupTarget(entry.backupTarget)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-[11px] text-slate-500">
                    {entry.timestamp}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
