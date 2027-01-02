/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import { Download } from 'lucide-react';
import { OrbView } from './components/OrbView';
import { useGeminiLiveVoice } from './hooks/useGeminiLiveVoice';

export default function App() {
  const [rms, setRms] = useState<number>(0.04);
  const liveVoice = useGeminiLiveVoice({
    onRms: setRms,
  });

  const handleOrbClick = async () => {
    if (liveVoice.active) {
      liveVoice.stop();
    } else {
      await liveVoice.start();
    }
  };

  return (
    <div className="min-h-screen bg-[#131314] text-[#E3E3E3]">
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#131314]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:gap-8 sm:px-6">
          <span className="text-sm font-semibold tracking-[0.06em] text-[#E3E3E3] sm:text-base">
            JARVIS
          </span>
          <a
            href="/api/download-project-zip"
            download="jarvis-2.0-android-project.zip"
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-[#E3E3E3] transition-colors hover:border-[#7B61FF]/60 hover:bg-[#7B61FF]/10 hover:text-white"
            title="Download complete repaired JARVIS 2.0 Android project ZIP"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download Project ZIP</span>
          </a>
        </div>
      </header>

      <main>
        <OrbView
          rms={rms}
          liveState={liveVoice.state}
          liveActive={liveVoice.active}
          liveVoiceName={liveVoice.voiceName}
          onLiveVoiceChange={liveVoice.setVoiceName}
          liveInputTranscript={liveVoice.inputTranscript}
          liveOutputTranscript={liveVoice.outputTranscript}
          liveSearchingQuery={liveVoice.searchingQuery}
          liveSources={liveVoice.sources}
          phoneActions={liveVoice.phoneActions}
          onRecordPhoneAction={liveVoice.recordPhoneAction}
          onDismissPhoneAction={liveVoice.dismissPhoneAction}
          skydiveActive={liveVoice.skydiveActive}
          skydiveCaption={liveVoice.skydiveCaption}
          skydiveHighlights={liveVoice.skydiveHighlights}
          skydiveCursor={liveVoice.skydiveCursor}
          onStartSkydive={() => void liveVoice.startSkydive()}
          onStopSkydive={liveVoice.stopSkydive}
          liveError={liveVoice.error}
          liveConfigured={liveVoice.configured}
          onOrbClick={() => void handleOrbClick()}
          onLiveSendText={liveVoice.sendText}
        />
      </main>
    </div>
  );
}
