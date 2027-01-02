export interface SkydiveHighlight {
  id: string;
  xNorm: number;
  yNorm: number;
  label: string;
}

export interface SkydiveCursor {
  xNorm: number;
  yNorm: number;
  visible: boolean;
  rippleId: number;
}

interface SkydiveOverlayProps {
  active: boolean;
  caption: string;
  highlights: SkydiveHighlight[];
  cursor?: SkydiveCursor | null;
  onStop: () => void;
}

export function SkydiveOverlay({
  active,
  caption,
  highlights,
  cursor,
  onStop,
}: SkydiveOverlayProps) {
  const showCursor = Boolean(cursor?.visible);
  if (!active && highlights.length === 0 && !showCursor) return null;

  const cursorLeftPct = cursor ? Math.max(1, Math.min(99, cursor.xNorm * 100)) : 50;
  const cursorTopPct = cursor ? Math.max(1, Math.min(99, cursor.yNorm * 100)) : 50;

  return (
    <>
      {/* Touch-pass-through annotation & virtual cursor layer */}
      <div
        className="pointer-events-none fixed inset-0 z-40 overflow-hidden"
        aria-hidden="true"
      >
        {highlights.map((h) => {
          const leftPct = Math.max(2, Math.min(98, h.xNorm * 100));
          const topPct = Math.max(2, Math.min(98, h.yNorm * 100));
          return (
            <div
              key={h.id}
              className="absolute -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${leftPct}%`, top: `${topPct}%` }}
            >
              <div className="relative flex items-center justify-center">
                <span className="absolute h-16 w-16 animate-ping rounded-full border-2 border-[#4FC3F7]/70" />
                <span className="h-14 w-14 rounded-full border-[3px] border-[#4FC3F7] bg-[#4FC3F7]/15 shadow-[0_0_24px_rgba(79,195,247,0.5)]" />
              </div>
              {h.label && (
                <div className="mt-2 whitespace-nowrap rounded-lg border border-[#4FC3F7]/70 bg-[#16181C]/95 px-2.5 py-1 text-center text-xs font-semibold text-white shadow-lg">
                  {h.label}
                </div>
              )}
            </div>
          );
        })}

        {showCursor && cursor && (
          <div
            className="absolute -translate-x-1/2 -translate-y-1/2 transition-all duration-300 ease-out"
            style={{ left: `${cursorLeftPct}%`, top: `${cursorTopPct}%` }}
          >
            <div className="relative flex items-center justify-center">
              {cursor.rippleId > 0 && (
                <span
                  key={cursor.rippleId}
                  className="absolute h-14 w-14 animate-ping rounded-full border-2 border-[#4FC3F7]"
                />
              )}
              <span className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-[#4FC3F7] bg-[#4FC3F7]/20 shadow-[0_0_16px_rgba(79,195,247,0.65)]">
                <span className="h-2.5 w-2.5 rounded-full bg-white shadow-[0_0_6px_rgba(0,0,0,0.6)]" />
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Floating SKYDIVE LIVE status pill with red STOP button */}
      {active && (
        <div
          className="fixed left-1/2 top-4 z-50 flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-[#8AB4F8]/40 bg-[#16181C]/95 py-1.5 pl-3.5 pr-2 shadow-2xl backdrop-blur-md"
          role="status"
          aria-live="polite"
        >
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.04em] text-[#8AB4F8]">
            <span className="h-2 w-2 animate-pulse rounded-full bg-[#4FC3F7]" aria-hidden="true" />
            SKYDIVE LIVE
          </span>
          <span className="max-w-[150px] truncate text-xs text-[#F1F3F4]">
            {caption || 'Watching screen...'}
          </span>
          <button
            type="button"
            onClick={onStop}
            className="rounded-full bg-[#EA4335] px-3 py-1 text-[11px] font-bold tracking-wide text-white transition-colors hover:bg-[#D93025] active:scale-95"
          >
            STOP
          </button>
        </div>
      )}
    </>
  );
}
