import { Loader2 } from 'lucide-react';

interface LoadingStateProps {
  label?: string;
  sublabel?: string;
}

export function LoadingState({
  label = 'Loading city telemetry…',
  sublabel = 'Fetching live data from FastAPI backend',
}: LoadingStateProps) {
  return (
    <div className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-slate-800/80 bg-slate-900/40 py-14 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
      <p className="text-sm font-medium text-slate-200">{label}</p>
      <p className="text-xs text-slate-400">{sublabel}</p>
    </div>
  );
}
