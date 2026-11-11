import { useState } from 'react';
import { useApp } from '../store/app';
import type { Person, Target } from '../types';

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export function CopyButton({ text, label, className = 'btn primary' }: { text: string; label: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className={className}
      onClick={async () => {
        if (await copyText(text)) {
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        }
      }}
    >
      {copied ? 'Copied' : label}
    </button>
  );
}

export const TARGETS: { id: Target; label: string }[] = [
  { id: 'person', label: 'Person' },
  { id: 'workAi', label: 'Work AI' },
  { id: 'personalAi', label: 'Personal AI' },
  { id: 'none', label: "Can't delegate" },
];

export const targetName = (t: Target | null, person?: Person) =>
  t === 'person' ? person?.name ?? 'a person' : t === 'workAi' ? 'Work AI' : t === 'personalAi' ? 'Personal AI' : 'you';

/** Pick a person from the roster, or type a new name to add them. */
export function PersonPicker({ value, onPick }: { value?: string; onPick: (personId: string) => void }) {
  const roster = useApp((s) => s.settings.roster);
  const saveSettings = useApp((s) => s.saveSettings);
  const [name, setName] = useState('');

  const add = () => {
    const n = name.trim();
    if (!n) return;
    const hit = roster.find((p) => p.name.toLowerCase() === n.toLowerCase());
    if (hit) onPick(hit.id);
    else {
      const p: Person = { id: Math.random().toString(36).slice(2, 10), name: n, role: '', channel: 'chat' };
      saveSettings({ roster: [...roster, p] });
      onPick(p.id);
    }
    setName('');
  };

  return (
    <div className="people">
      {roster.map((p) => (
        <button key={p.id} className={'pill' + (value === p.id ? ' on' : '')} onClick={() => onPick(p.id)} title={p.role}>
          {p.name}
        </button>
      ))}
      <input
        className="pill-input"
        placeholder={roster.length ? 'Someone else' : 'Who? Type a name'}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && add()}
        onBlur={add}
      />
    </div>
  );
}
