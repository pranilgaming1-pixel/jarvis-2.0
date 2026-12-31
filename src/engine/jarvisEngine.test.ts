import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkForFastTts,
  classifyConfirmationReply,
  createInitialBrainState,
  executeMultiCommand,
  isWakeHit,
  normalizeCommand,
  resolveConfirmationGate,
  routeCommand,
  splitMultiCommands,
  summarizeMultiSteps,
} from './jarvisEngine';

test('normalizeCommand strips wake word, politeness fillers, and punctuation', () => {
  assert.equal(normalizeCommand('Hey Jarvis, could you please turn on the flashlight?'), 'turn on the flashlight');
  assert.equal(normalizeCommand('Jarvis please open Instagram!'), 'open instagram');
  assert.equal(normalizeCommand('Can you check my battery.'), 'check my battery');
});

test('isWakeHit recognizes fuzzy wake variants', () => {
  assert.equal(isWakeHit('hey jarvis open youtube'), true);
  assert.equal(isWakeHit('jar vis turn on light'), true);
  assert.equal(isWakeHit('chavis what time is it'), true);
  assert.equal(isWakeHit('hello world'), false);
});

test('splitMultiCommands protects quoted text while splitting connectors', () => {
  const parts = splitMultiCommands(
    'Hey Jarvis, turn on flashlight, wait 2 seconds, and then send message "hey, and goodbye; see you soon" to Aarav; also check battery'
  );
  assert.deepEqual(parts, [
    'turn on flashlight',
    'wait 2 seconds',
    'send message "hey, and goodbye; see you soon" to Aarav',
    'check battery',
  ]);
});

test('chunkForFastTts and summarizeMultiSteps format concise JARVIS responses', () => {
  assert.equal(
    summarizeMultiSteps(['Flashlight on.', 'Volume muted.', 'Instagram opened.']),
    'Done: flashlight on, volume muted, Instagram opened.'
  );
  const chunks = chunkForFastTts('Flashlight on. Volume at 40%. Opening Instagram.');
  assert.deepEqual(chunks, ['Flashlight on.', 'Volume at 40%.', 'Opening Instagram.']);
});

test('routeCommand handles Tier 1, Tier 2 reinforcement, and Tier 3 curiosity queueing', () => {
  const initial = createInitialBrainState();

  const torch = routeCommand('turn on the flashlight', initial);
  assert.equal(torch.tier, 'tier1');
  assert.equal(torch.spokenResponse, 'Flashlight on.');
  assert.equal(torch.nextState.torchOn, true);

  const kb = routeCommand('what is the capital of nepal', torch.nextState);
  assert.equal(kb.tier, 'tier2');
  assert.match(kb.spokenResponse, /Kathmandu/);
  const updatedNepal = kb.nextState.knowledgeBase.find((k) => k.topic === 'nepal capital');
  assert.ok(updatedNepal && updatedNepal.hits === 3);

  const unknown = routeCommand('explain quantum error correction', kb.nextState);
  assert.equal(unknown.tier, 'tier3');
  assert.equal(unknown.nextState.curiosityQueue[0].query, 'explain quantum error correction');
});

test('executeMultiCommand pauses on confirmation gate and resumes remaining steps', () => {
  const initial = createInitialBrainState();
  const paused = executeMultiCommand(
    'turn on flashlight, send message "hey, on my way" to Aarav, and check battery',
    initial
  );

  assert.equal(paused.nextState.torchOn, true);
  assert.ok(paused.pendingConfirmation !== null);
  assert.deepEqual(paused.pendingConfirmation.remainingSteps, ['check battery']);
  assert.ok(paused.logs.some((l) => l.tag === 'MULTI_CMD_PAUSED'));

  const resumed = resolveConfirmationGate('yes', paused.pendingConfirmation, paused.nextState);
  assert.equal(resumed.pendingConfirmation, null);
  assert.ok(resumed.spokenLines.some((line) => /sent/i.test(line)));
  assert.ok(resumed.spokenLines.some((line) => /84%/.test(line)));
  assert.ok(resumed.logs.some((l) => l.tag === 'MULTI_CMD_DONE'));
});

test('resolveConfirmationGate supports cancel all and skip', () => {
  const initial = createInitialBrainState();
  const paused = executeMultiCommand('lock screen and turn on flashlight', initial);
  assert.ok(paused.pendingConfirmation !== null);

  assert.equal(classifyConfirmationReply('cancel all'), 'cancel_all');
  const aborted = resolveConfirmationGate('cancel all', paused.pendingConfirmation, paused.nextState);
  assert.equal(aborted.pendingConfirmation, null);
  assert.equal(aborted.nextState.torchOn, false);

  const skipped = resolveConfirmationGate('skip', paused.pendingConfirmation, paused.nextState);
  assert.equal(skipped.pendingConfirmation, null);
  assert.equal(skipped.nextState.torchOn, true);
});

test('workingContext remembers last sender/app for follow-up reply and handles greetings naturally', () => {
  const initial = createInitialBrainState();

  const greeting = routeCommand('hello', initial);
  assert.equal(greeting.tier, 'tier2');
  assert.match(greeting.spokenResponse, /listening/i);

  const inbox = routeCommand('check unread messages', greeting.nextState);
  assert.equal(inbox.nextState.workingContext?.lastRecipient, 'Aarav');
  assert.equal(inbox.nextState.workingContext?.lastApp, 'WhatsApp');

  const replyFollowUp = routeCommand('reply to him saying "be there soon"', inbox.nextState);
  assert.equal(replyFollowUp.requiresConfirmation, true);
  assert.match(replyFollowUp.confirmationLabel ?? '', /Aarav/);
  assert.match(replyFollowUp.confirmationLabel ?? '', /WhatsApp/);
});

test('routeCommand knows local time and today date across natural phrasings', () => {
  const initial = createInitialBrainState();
  const sampleNow = new Date(2026, 11, 30, 14, 5); // Dec 30, 2026 2:05 PM local

  const timeA = routeCommand("what's the time?", initial, false, sampleNow);
  assert.equal(timeA.tier, 'tier1');
  assert.equal(timeA.action, 'get_time()');
  assert.equal(timeA.spokenResponse, 'It is 2:05 PM.');

  const dateA = routeCommand("what is today's date", initial, false, sampleNow);
  assert.equal(dateA.tier, 'tier1');
  assert.equal(dateA.action, 'get_date()');
  assert.equal(dateA.spokenResponse, 'Today is Wednesday, December 30, 2026.');

  const dateB = routeCommand('what day is it', initial, false, sampleNow);
  assert.equal(dateB.tier, 'tier1');
  assert.equal(dateB.action, 'get_date()');

  const combined = executeMultiCommand('time and date', initial);
  assert.equal(combined.steps.length, 2);
  assert.match(combined.spokenLines[0], /It is /);
  assert.match(combined.spokenLines[0], /Today is /);
});

test('routeCommand opens popular and arbitrary other apps and remembers lastApp', () => {
  const initial = createInitialBrainState();

  const spotify = routeCommand('open the spotify app', initial);
  assert.equal(spotify.tier, 'tier1');
  assert.equal(spotify.targetPackage, 'com.spotify.music');
  assert.equal(spotify.targetUrl, 'https://open.spotify.com/');
  assert.equal(spotify.spokenResponse, 'Opening Spotify.');
  assert.equal(spotify.nextState.workingContext?.lastApp, 'Spotify');

  const calc = routeCommand('launch calculator', spotify.nextState);
  assert.equal(calc.targetPackage, 'com.google.android.calculator');
  assert.equal(calc.spokenResponse, 'Opening Calculator.');

  const otherApp = routeCommand('open Notion', calc.nextState);
  assert.equal(otherApp.tier, 'tier1');
  assert.equal(otherApp.action, 'openApp(Notion)');
  assert.equal(otherApp.spokenResponse, 'Opening Notion.');
  assert.equal(otherApp.nextState.workingContext?.lastApp, 'Notion');

  const multiOpen = executeMultiCommand('Open Spotify and check battery', initial);
  assert.equal(multiOpen.openedApp?.label, 'Spotify');
  assert.equal(multiOpen.openedApp?.url, 'https://open.spotify.com/');
  assert.match(multiOpen.spokenLines[0], /Opening Spotify/i);

  const reopen = routeCommand('open it', otherApp.nextState);
  assert.equal(reopen.spokenResponse, 'Opening Notion.');
});

test('normalizeCommand strips apostrophes and mute sets volume to zero', () => {
  assert.equal(normalizeCommand("What's today's date?"), 'whats todays date');
  const initial = createInitialBrainState();
  const muted = routeCommand('mute', initial);
  assert.equal(muted.tier, 'tier1');
  assert.equal(muted.action, 'muteVolume()');
  assert.equal(muted.spokenResponse, 'Volume muted.');
  assert.equal(muted.nextState.volume, 0);
});

test('curiosityQueue deduplicates repeated normalized topics', () => {
  const initial = createInitialBrainState();
  const first = routeCommand('Who is the prime minister of Nepal?', initial);
  assert.equal(first.tier, 'tier3');
  const lenAfterFirst = first.nextState.curiosityQueue.length;

  const second = routeCommand("who's the prime minister of nepal", first.nextState);
  assert.equal(second.nextState.curiosityQueue.length, lenAfterFirst + 1);

  const duplicate = routeCommand('WHO IS THE PRIME MINISTER OF NEPAL!', first.nextState);
  assert.equal(duplicate.nextState.curiosityQueue.length, lenAfterFirst);
});



