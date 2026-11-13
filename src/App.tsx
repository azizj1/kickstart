import { useEffect, useRef, useState } from 'react';
import { firebaseConfigured } from './firebase-config';
import { signInWithGoogle, signOutUser, watchUser, type AppUser } from './firebase';
import { cloudBackend, localBackend } from './store/storage';
import { useApp } from './store/app';
import { prettyDay, today } from './lib/dates';
import { Ritual, RitualClockDriver } from './components/Ritual';
import { Focus } from './components/Focus';
import { SettingsPage } from './components/Settings';
import { ArchivePage } from './components/Archive';
import { UpcomingPage } from './components/Upcoming';
import { TimerDriver } from './components/Timer';

export function App() {
  const phase = useApp((s) => s.phase);
  const init = useApp((s) => s.init);
  const [auth, setAuth] = useState<'checking' | 'out' | 'in'>(firebaseConfigured ? 'checking' : 'in');
  const userRef = useRef<AppUser | null>(null);

  useEffect(() => {
    if (!firebaseConfigured) {
      void init(localBackend(), null);
      return;
    }
    return watchUser((user) => {
      userRef.current = user;
      setAuth(user ? 'in' : 'out');
      if (user) void init(cloudBackend(user.uid), user);
    });
  }, [init]);

  // Reload when the tab comes back after a while or the calendar day has changed, so the tray rules
  // run on the new day and edits made on the other laptop show up.
  useEffect(() => {
    let hiddenAt = 0;
    const onVis = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
        return;
      }
      const s = useApp.getState();
      if (s.phase !== 'ready' || !s.backend || s.planning || s.chatBusy || s.timer) return;
      if (s.today !== today() || Date.now() - hiddenAt > 5 * 60_000) void s.init(s.backend, s.user);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  if (auth === 'checking') return <Splash text="Checking sign in" />;
  if (auth === 'out') return <SignIn />;
  if (phase === 'loading') return <Splash text="Loading your board" />;
  if (phase === 'failed') return <LoadFailed />;
  return <Shell />;
}

function Splash({ text }: { text: string }) {
  return (
    <div className="splash">
      <Wordmark />
      <p>{text}</p>
    </div>
  );
}

function Wordmark() {
  return (
    <span className="wordmark">
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 2l12 8-12 8z" /></svg>
      Kickstart
    </span>
  );
}

function SignIn() {
  const [err, setErr] = useState('');
  return (
    <div className="signin">
      <Wordmark />
      <h1>Start the thing you have been avoiding.</h1>
      <p>Five minutes each morning to sort what you dread, hand off what you can, and get a first step for the rest.</p>
      <button
        className="btn primary big"
        onClick={() => signInWithGoogle().catch(() => setErr('Sign in did not complete. Allow the popup and try again.'))}
      >
        Sign in with Google
      </button>
      {err && <p className="inline-error">{err}</p>}
    </div>
  );
}

function LoadFailed() {
  const s = useApp();
  return (
    <div className="splash">
      <Wordmark />
      <p>Could not load your data. {s.loadError}</p>
      <p className="hint">If this is a new Firebase project, check that Firestore is turned on and the rules from firestore.rules are published.</p>
      <button className="btn" onClick={() => s.backend && s.init(s.backend, s.user)}>Try again</button>
    </div>
  );
}

/** Covers the screen while Claude builds the plan, so it is obvious something is happening. */
function PlanningOverlay() {
  const planning = useApp((s) => s.planning);
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    if (!planning) return;
    setSecs(0);
    const id = setInterval(() => setSecs((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [planning]);
  if (!planning) return null;
  const stage =
    secs < 4 ? 'Reading your board' : secs < 10 ? 'Lining up the handoffs' : secs < 18 ? 'Drafting messages and prompts' : 'Finishing the plan';
  return (
    <div className="planning" role="status" aria-live="polite">
      <div className="planning-box">
        <div className="planning-bars" aria-hidden="true"><i /><i /><i /><i /></div>
        <p className="planning-title">Claude is building your plan</p>
        <p className="planning-stage">{stage}</p>
        <p className="hint">Usually 10 to 30 seconds. {secs}s so far.</p>
      </div>
    </div>
  );
}

function Shell() {
  const screen = useApp((s) => s.screen);
  const hasPlan = useApp((s) => !!s.day.plan);
  const day = useApp((s) => s.today);
  const user = useApp((s) => s.user);
  const mode = useApp((s) => s.backend?.mode);
  const error = useApp((s) => s.error);
  const setScreen = useApp((s) => s.setScreen);
  const clearError = useApp((s) => s.clearError);
  const hasKey = useApp((s) => !!s.settings.apiKey.trim());

  const showing = screen === 'settings' || screen === 'archive' || screen === 'upcoming' ? screen : screen === 'ritual' || !hasPlan ? 'ritual' : 'focus';
  const onToday = showing === 'ritual' || showing === 'focus';

  return (
    <div className="shell">
      <header className="topbar">
        <Wordmark />
        <span className="today">{prettyDay(day)}</span>
        <nav>
          <button className={onToday ? 'tab on' : 'tab'} onClick={() => setScreen('auto')}>Today</button>
          <button className={showing === 'upcoming' ? 'tab on' : 'tab'} onClick={() => setScreen('upcoming')}>Upcoming</button>
          <button className={showing === 'archive' ? 'tab on' : 'tab'} onClick={() => setScreen('archive')}>Archive</button>
          <button className={showing === 'settings' ? 'tab on' : 'tab'} onClick={() => setScreen('settings')}>
            Settings{!hasKey && <span className="dot" title="Claude API key missing" />}
          </button>
        </nav>
        <span className="who">
          {mode === 'local' ? (
            <span className="badge" title="Firebase is not configured yet. Data stays in this browser.">Local mode</span>
          ) : (
            <>
              {user?.name || user?.email}
              <button className="link" onClick={() => signOutUser()}>Sign out</button>
            </>
          )}
        </span>
      </header>
      {error && (
        <div className="banner" role="alert">
          {error}
          <button className="link" onClick={clearError}>Dismiss</button>
        </div>
      )}
      <main>
        {showing === 'settings' ? <SettingsPage /> : showing === 'archive' ? <ArchivePage /> : showing === 'upcoming' ? <UpcomingPage /> : showing === 'ritual' ? <Ritual /> : <Focus />}
      </main>
      <TimerDriver />
      <RitualClockDriver />
      <PlanningOverlay />
    </div>
  );
}
