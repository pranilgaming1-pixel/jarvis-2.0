export type VoiceState =
  | 'WAKE_IDLE'
  | 'COMMAND_CAPTURE'
  | 'LOCAL_TRANSCRIBE'
  | 'SPEAKING_LOCKED';

export type LogTag =
  | 'MISSING_MODELS'
  | 'MIC_RMS'
  | 'WAKE_HIT'
  | 'VAD_START'
  | 'VAD_END'
  | 'LOCAL_TRANSCRIPT'
  | 'ROUTE'
  | 'ACTION_EXECUTED'
  | 'MULTI_CMD_STEPS'
  | 'MULTI_CMD_RUN'
  | 'MULTI_CMD_PAUSED'
  | 'MULTI_CMD_DONE'
  | 'TTS_QUEUE_START'
  | 'TTS_CHUNK_PLAY'
  | 'TTS_DONE'
  | 'RESPONSE_SENT'
  | 'BG_LEARN_START'
  | 'BG_LEARN_DONE'
  | 'BG_LEARN_ERR'
  | 'QA_EXTRACT_HIT'
  | 'QA_EXTRACT_FALLBACK'
  | 'QA_CACHE_REFRESH'
  | 'QA_BIO_HOP';

export interface LogEntry {
  id: string;
  timestamp: string;
  tag: LogTag;
  message: string;
}

export interface KnowledgeEntry {
  id: number;
  topic: string;
  answer: string;
  directAnswer?: string;
  summary?: string;
  personBio?: string;
  confidence: number;
  hits: number;
  source: 'local_seed' | 'web_learner' | 'user_taught';
  updatedAt: string;
}

export interface CuriosityItem {
  id: number;
  query: string;
  status: 'queued' | 'learned' | 'failed';
  createdAt: string;
}

export interface SocialMessage {
  id: number;
  app: string;
  packageName: string;
  sender: string;
  text: string;
  timestamp: string;
  read: boolean;
}

export interface AuditEntry {
  id: number;
  action: string;
  tier: 'tier1' | 'tier2' | 'tier3' | 'gate';
  outcome: 'executed' | 'queued' | 'confirmed' | 'cancelled' | 'skipped' | 'answered';
  detail: string;
  timestamp: string;
}

export interface WorkingContext {
  lastApp: string | null;
  lastRecipient: string | null;
  lastTopic: string | null;
}

export interface ConversationTurn {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  route: string;
  timestamp: string;
}

export interface JarvisBrainState {
  knowledgeBase: KnowledgeEntry[];
  curiosityQueue: CuriosityItem[];
  socialInbox: SocialMessage[];
  actionAudit: AuditEntry[];
  workingContext?: WorkingContext;
  conversationTurns?: ConversationTurn[];
  torchOn: boolean;
  volume: number;
  batteryLevel: number;
}

export interface PendingConfirmation {
  actionLabel: string;
  command: string;
  remainingSteps: string[];
  originalTranscript: string;
}

export type RouteTier = 'tier1' | 'tier2' | 'tier3' | 'gate';

export interface RouteDecision {
  tier: RouteTier;
  action: string;
  spokenResponse: string;
  requiresConfirmation?: boolean;
  confirmationLabel?: string;
  waitMs?: number;
  targetPackage?: string;
  targetUrl?: string;
  targetAppLabel?: string;
  nextState: JarvisBrainState;
  outcome: AuditEntry['outcome'];
}

export interface OpenedAppInfo {
  label: string;
  pkg: string;
  url?: string;
}

export interface MultiCmdExecutionResult {
  steps: string[];
  spokenLines: string[];
  pendingConfirmation: PendingConfirmation | null;
  openedApp?: OpenedAppInfo | null;
  nextState: JarvisBrainState;
  logs: Array<{ tag: LogTag; message: string }>;
}

export interface BlueprintFile {
  id: string;
  path: string;
  phase: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  language: 'dart' | 'kotlin' | 'yaml' | 'xml' | 'text' | 'markdown';
  title: string;
  summary: string;
  content: string;
}
