let sharedAudioCtx: AudioContext | null = null;
let unlockListenersAttached = false;
let lastChimeAtMs = 0;

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function initChatSoundUnlock(): void {
  if (typeof window === 'undefined' || unlockListenersAttached) return;
  unlockListenersAttached = true;

  const unlock = () => {
    try {
      const ctx = getOrCreateAudioContext();
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      if (ctx && ctx.state === 'running') {
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('touchstart', unlock);
        window.removeEventListener('keydown', unlock);
        window.removeEventListener('click', unlock);
      }
    } catch {
      // ignore audio unlock errors
    }
  };

  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
  window.addEventListener('click', unlock, { passive: true });
}

export function playChatNotificationSound(force = false): void {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (!force && now - lastChimeAtMs < 1200) return;
  lastChimeAtMs = now;

  try {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return;

    const triggerTone = () => {
      try {
        const t0 = ctx.currentTime;
        // Pleasant two-note notification chime (G5 -> C6)
        const notes = [
          { freq: 783.99, start: t0, dur: 0.14, peak: 0.11 },
          { freq: 1046.5, start: t0 + 0.11, dur: 0.24, peak: 0.12 },
        ];

        for (const note of notes) {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(note.freq, note.start);
          gain.gain.setValueAtTime(0.0001, note.start);
          gain.gain.linearRampToValueAtTime(note.peak, note.start + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, note.start + note.dur);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(note.start);
          osc.stop(note.start + note.dur + 0.02);
        }
      } catch {
        // ignore playback errors
      }
    };

    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          if (ctx.state === 'running') triggerTone();
        })
        .catch(() => {});
    } else if (ctx.state === 'running') {
      triggerTone();
    }
  } catch {
    // ignore audio errors
  }
}
