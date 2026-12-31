import { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2, Search } from 'lucide-react';
import { ALL_BLUEPRINT_FILES, PHASE_META } from '../blueprint';
import type { BlueprintFile } from '../engine/types';

export function BlueprintView() {
  const [selectedPhase, setSelectedPhase] = useState<number | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(ALL_BLUEPRINT_FILES[0].id);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ALL_BLUEPRINT_FILES.filter((file) => {
      const phaseOk = selectedPhase === 'all' || file.phase === selectedPhase;
      const queryOk =
        !q ||
        file.path.toLowerCase().includes(q) ||
        file.title.toLowerCase().includes(q) ||
        file.summary.toLowerCase().includes(q);
      return phaseOk && queryOk;
    });
  }, [selectedPhase, searchQuery]);

  const activeFile: BlueprintFile =
    filteredFiles.find((f) => f.id === selectedId) ??
    filteredFiles[0] ??
    ALL_BLUEPRINT_FILES[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopiedId(activeFile.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      setCopiedId(null);
    }
  };

  const handleDownloadSingle = () => {
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = activeFile.path.split('/').pop() ?? 'file.txt';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const codeLines = activeFile.content.split('\n');

  return (
    <section
      aria-label="Phase 1 to 7 Android Source Code Blueprint"
      className="mx-auto w-full max-w-6xl px-6 py-8"
    >
      <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#E3E3E3]">
            Phase 1–7 Source Blueprint
          </h1>
          <p className="mt-1 text-sm text-[#A1A1AA]">
            {ALL_BLUEPRINT_FILES.length} complete Flutter, Kotlin, XML, and CI files with zero stubs or placeholders.
          </p>
        </div>

        <div className="relative w-full md:w-72">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search blueprint files"
            placeholder="Filter by filename or phase..."
            className="min-h-[40px] w-full rounded-lg border border-white/15 bg-[#1B1B1E] pl-9 pr-3 text-sm text-[#E3E3E3] placeholder-[#71717A] outline-none focus:border-[#7B61FF]"
          />
        </div>
      </div>

      {/* Phase segmented filter */}
      <div className="mb-6 flex flex-wrap gap-1 rounded-xl border border-white/10 bg-[#1B1B1E] p-1">
        <button
          type="button"
          onClick={() => setSelectedPhase('all')}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            selectedPhase === 'all'
              ? 'bg-[#2C2C32] text-[#E3E3E3]'
              : 'text-[#A1A1AA] hover:text-[#E3E3E3]'
          }`}
        >
          All Phases
        </button>
        {([1, 2, 3, 4, 5, 6, 7] as const).map((phase) => (
          <button
            key={phase}
            type="button"
            onClick={() => setSelectedPhase(phase)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              selectedPhase === phase
                ? 'bg-[#2C2C32] text-[#E3E3E3]'
                : 'text-[#A1A1AA] hover:text-[#E3E3E3]'
            }`}
          >
            {PHASE_META[phase].title}
          </button>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* File sidebar */}
        <aside className="max-h-[68vh] overflow-y-auto rounded-2xl border border-white/10 bg-[#1B1B1E] p-2 lg:col-span-4">
          {filteredFiles.length === 0 ? (
            <p className="p-4 text-xs text-[#A1A1AA]">No files match your filter.</p>
          ) : (
            <ul className="space-y-1">
              {filteredFiles.map((file) => {
                const isSelected = file.id === activeFile.id;
                return (
                  <li key={file.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(file.id)}
                      className={`flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors ${
                        isSelected
                          ? 'bg-[#28282F] text-[#E3E3E3]'
                          : 'text-[#A1A1AA] hover:bg-white/5 hover:text-[#E3E3E3]'
                      }`}
                    >
                      <FileCode2 className="mt-0.5 h-4 w-4 shrink-0 text-[#8AB4F8]" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium">{file.title}</p>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-[#71717A]">
                          P{file.phase} · {file.path}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        {/* Code Viewer */}
        <div className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#1B1B1E] lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 px-5 py-4 sm:flex-nowrap">
            <div className="min-w-0 flex-1">
              <p className="truncate font-mono text-xs text-[#8AB4F8]">{activeFile.path}</p>
              <p className="mt-1 truncate text-xs text-[#A1A1AA]">
                {PHASE_META[activeFile.phase].title} · {activeFile.summary}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 text-xs font-medium text-[#E3E3E3] transition-colors hover:bg-white/10 whitespace-nowrap shrink-0"
              >
                {copiedId === activeFile.id ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedId === activeFile.id ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={handleDownloadSingle}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 text-xs font-medium text-[#E3E3E3] transition-colors hover:bg-white/10 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </button>
            </div>
          </div>

          <div className="max-h-[60vh] overflow-auto bg-[#131314] p-4 font-mono text-xs leading-relaxed">
            <table className="w-full border-collapse">
              <tbody>
                {codeLines.map((line, index) => (
                  <tr key={index}>
                    <td className="select-none pr-4 text-right align-top text-[#52525B] tabular-nums">
                      {index + 1}
                    </td>
                    <td className="whitespace-pre text-[#E3E3E3]">{line || ' '}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
