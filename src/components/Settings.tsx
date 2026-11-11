import { useState } from 'react';
import { useApp } from '../store/app';
import { MODELS, type Card, type Person } from '../types';
import { newId, shortDay } from '../lib/dates';

/** Text that saves when you leave the field. */
function Field({ label, hint, value, onSave, rows, type = 'text', placeholder }: {
  label: string; hint?: string; value: string; onSave: (v: string) => void; rows?: number; type?: string; placeholder?: string;
}) {
  const id = 'f' + label.replace(/\W/g, '');
  const props = {
    id, defaultValue: value, placeholder,
    onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => e.target.value !== value && onSave(e.target.value),
  };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {hint && <p className="hint">{hint}</p>}
      {rows ? <textarea rows={rows} {...props} /> : <input type={type} autoComplete="off" {...props} />}
    </div>
  );
}

export function SettingsPage() {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const mode = useApp((s) => s.backend?.mode);

  const setPerson = (id: string, patch: Partial<Person>) =>
    save({ roster: settings.roster.map((p) => (p.id === id ? { ...p, ...patch } : p)) });

  return (
    <div className="settings">
      <h1>Settings and memory</h1>
      <p className="lede">Everything on this page is sent to Claude with each request, so drafts sound like you and go to the right people.</p>

      <section>
        <h2>Claude</h2>
        <Field
          label="Claude API key" type="password" value={settings.apiKey} placeholder="sk-ant-..."
          hint={mode === 'local'
            ? 'Stored in this browser only while in local mode. Used to call Claude directly from this page.'
            : 'Stored in your own Firestore document, readable only by your account. Used to call Claude directly from this page.'}
          onSave={(v) => save({ apiKey: v.trim() })}
        />
        <div className="field">
          <label htmlFor="model">Model</label>
          <select id="model" value={settings.model} onChange={(e) => save({ model: e.target.value })}>
            {MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            {!MODELS.some((m) => m.id === settings.model) && <option value={settings.model}>{settings.model}</option>}
          </select>
        </div>
      </section>

      <section>
        <h2>About you</h2>
        <Field
          label="About me" rows={5} value={settings.aboutMe}
          hint="Your role, what your team does, and how you write messages (short and direct, warm, formal)."
          onSave={(v) => save({ aboutMe: v })}
        />
      </section>

      <section>
        <h2>People you hand things to</h2>
        <p className="hint">These appear as one tap choices when you pick Person. Claude adds names it sees on your cards.</p>
        <div className="roster">
          {settings.roster.map((p) => (
            <div className="roster-row" key={p.id}>
              <input aria-label="Name" defaultValue={p.name} placeholder="Name" onBlur={(e) => e.target.value !== p.name && setPerson(p.id, { name: e.target.value })} />
              <input aria-label="Role" defaultValue={p.role} placeholder="Role, and what they are good for" onBlur={(e) => e.target.value !== p.role && setPerson(p.id, { role: e.target.value })} />
              <select aria-label="Channel" value={p.channel} onChange={(e) => setPerson(p.id, { channel: e.target.value as Person['channel'] })}>
                <option value="chat">Chat</option>
                <option value="email">Email</option>
              </select>
              <button className="link" onClick={() => save({ roster: settings.roster.filter((x) => x.id !== p.id) })}>Remove</button>
            </div>
          ))}
        </div>
        <button className="btn small" onClick={() => save({ roster: [...settings.roster, { id: newId(), name: '', role: '', channel: 'chat' }] })}>Add a person</button>
      </section>

      <section>
        <h2>Your AIs</h2>
        <Field
          label="Work AI" rows={4} value={settings.workAiNotes}
          hint="What it can do and reach (docs, code, calendar, internal tools). Prompts for work tasks lean on this."
          onSave={(v) => save({ workAiNotes: v })}
        />
        <Field
          label="Personal AI" rows={4} value={settings.personalAiNotes}
          hint="Same, for the AI you use on your own computer."
          onSave={(v) => save({ personalAiNotes: v })}
        />
      </section>

      <section>
        <h2>What Claude has learned</h2>
        <p className="hint">Claude adds to this while planning and chatting. Fix or remove anything that is wrong. It never stores your daily tasks.</p>
        {settings.learnings.length === 0 && <p className="empty">Nothing yet. This fills in as you use Kickstart.</p>}
        {settings.learnings.map((l) => (
          <div className="learning" key={l.id}>
            <span className="learning-date">{shortDay(l.date)}</span>
            <textarea
              rows={2} defaultValue={l.text} aria-label="Learning"
              onBlur={(e) => e.target.value !== l.text && save({ learnings: settings.learnings.map((x) => (x.id === l.id ? { ...x, text: e.target.value } : x)) })}
            />
            <button className="link" onClick={() => save({ learnings: settings.learnings.filter((x) => x.id !== l.id) })}>Remove</button>
          </div>
        ))}
      </section>

      <Archive />
    </div>
  );
}

function Archive() {
  const loadArchived = useApp((s) => s.loadArchived);
  const restore = useApp((s) => s.restoreCard);
  const [cards, setCards] = useState<Card[] | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setBusy(true);
    try {
      const all = await loadArchived();
      setCards(all.sort((a, b) => b.createdAt - a.createdAt).slice(0, 100));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h2>Archive</h2>
      <p className="hint">Cards that expired, finished, or were dropped. Restore one to put it back on today's board.</p>
      {cards === null ? (
        <button className="btn small" disabled={busy} onClick={load}>{busy ? 'Loading' : 'Show archived cards'}</button>
      ) : cards.length === 0 ? (
        <p className="empty">The archive is empty.</p>
      ) : (
        <ul className="archive">
          {cards.map((c) => (
            <li key={c.id}>
              <span>{c.title}</span>
              <span className="hint">{shortDay(c.boardDay)}</span>
              <button className="link" onClick={() => { restore(c); setCards(cards.filter((x) => x.id !== c.id)); }}>Restore</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
