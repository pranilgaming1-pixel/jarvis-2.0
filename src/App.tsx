/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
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
          liveError={liveVoice.error}
          liveConfigured={liveVoice.configured}
          onOrbClick={() => void handleOrbClick()}
          onLiveSendText={liveVoice.sendText}
        />
      </main>
    </div>
  );
}
