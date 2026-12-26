/**
 * Lets every open tab know a telehealth call is in progress, so an idle
 * dashboard in another tab does not sign the user out of the call.
 */
const KEY = 'telehealth_call_active_at';
const HEARTBEAT_MS = 15_000;
// Longer than the once-a-minute throttling browsers apply to hidden tabs. If
// the call tab crashes, the idle timer resumes after this.
const STALE_AFTER_MS = 2 * 60 * 1000;

/** Marks a call as active until the returned function is called. */
export const beginCallActivity = (): (() => void) => {
  const beat = () => localStorage.setItem(KEY, String(Date.now()));
  beat();
  const interval = setInterval(beat, HEARTBEAT_MS);
  return () => {
    clearInterval(interval);
    localStorage.removeItem(KEY);
  };
};

export const isCallActive = (): boolean => {
  const last = Number(localStorage.getItem(KEY));
  return last > 0 && Date.now() - last < STALE_AFTER_MS;
};
