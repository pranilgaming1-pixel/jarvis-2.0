import JSZip from 'jszip';
import type { BlueprintFile } from '../engine/types';
import { AUTONOMOUS_SKILL_FILES } from './autonomous_skill_brain';
import { COGNITIVE_BRAIN_FILES } from './cognitive_brain';
import { CORE_BRAIN_AGENT_FILES } from './core_brain_agent';
import { PHASE_1_2_FILES } from './phase1_2';
import { PHASE_3_4_FILES } from './phase3_4';
import { PHASE_5_6_7_FILES } from './phase5_6_7';
import { RESPONSE_SYSTEM_FILES } from './response_system';
import { SKYDIVE_MODE_FILES } from './skydive_mode';

export const PHASE_META: Record<1 | 2 | 3 | 4 | 5 | 6 | 7, { title: string; subtitle: string }> = {
  1: { title: 'Phase 1', subtitle: 'Models, Assets & CI Pipeline' },
  2: { title: 'Phase 2', subtitle: 'Voice Isolate & Response System' },
  3: { title: 'Phase 3', subtitle: 'Core Brain, Agent Loop & Memory' },
  4: { title: 'Phase 4', subtitle: 'Social Bridge & Safety Gate' },
  5: { title: 'Phase 5', subtitle: 'PhoneBrain, Router & Orb UI' },
  6: { title: 'Phase 6', subtitle: 'Native Android Kotlin' },
  7: { title: 'Phase 7', subtitle: 'Setup & APK Sideload' },
};

export const ALL_BLUEPRINT_FILES: BlueprintFile[] = [
  ...PHASE_1_2_FILES,
  ...RESPONSE_SYSTEM_FILES,
  ...PHASE_3_4_FILES,
  ...AUTONOMOUS_SKILL_FILES,
  ...COGNITIVE_BRAIN_FILES,
  ...SKYDIVE_MODE_FILES,
  ...CORE_BRAIN_AGENT_FILES,
  ...PHASE_5_6_7_FILES,
];

export async function downloadProjectZip(): Promise<void> {
  const zip = new JSZip();
  for (const file of ALL_BLUEPRINT_FILES) {
    if (file.path === 'PROJECT_TREE.txt') {
      zip.file('PROJECT_TREE.txt', file.content);
      continue;
    }
    zip.file(file.path, file.content);
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'jarvis-offline-android.zip';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
