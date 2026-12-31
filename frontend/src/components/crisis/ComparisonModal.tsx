import { X } from 'lucide-react';
import { ModeComparison, type ComparisonPair } from './ModeComparison';

interface ComparisonModalProps {
  comparison: ComparisonPair | null;
  onClose: () => void;
}

export function ComparisonModal({ comparison, onClose }: ComparisonModalProps) {
  if (!comparison) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Comparison results"
    >
      <div
        className="relative max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-700/80 bg-[#0b1220] p-1 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close comparison"
          className="absolute right-4 top-4 z-10 rounded-lg border border-slate-700/80 bg-slate-900/90 p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
        <ModeComparison comparison={comparison} />
      </div>
    </div>
  );
}
