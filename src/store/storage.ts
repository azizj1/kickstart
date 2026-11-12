import {
  collection, doc, getDoc, getDocs, query, setDoc, where, writeBatch,
} from 'firebase/firestore';
import { firestore } from '../firebase';
import { emptyDay, emptySettings, type Card, type Day, type DayDoc, type Settings } from '../types';

/** Where the data lives. Two backends: Firestore (signed in) and local storage (local mode). */
export interface Backend {
  mode: 'cloud' | 'local';
  load(day: Day): Promise<{ settings: Settings; cards: Card[]; day: DayDoc }>;
  saveSettings(s: Settings): Promise<void>;
  saveCards(cards: Card[]): Promise<void>;
  saveDay(d: DayDoc): Promise<void>;
  loadArchived(): Promise<Card[]>;
  /** Cards by id, whatever their status. Ids with no card are left out. */
  loadCards(ids: string[]): Promise<Card[]>;
}

export function cloudBackend(uid: string): Backend {
  const db = firestore();
  const userRef = doc(db, 'users', uid);
  const cardsCol = collection(db, 'users', uid, 'cards');
  const dayRef = (day: Day) => doc(db, 'users', uid, 'days', day);
  const live = ['active', 'fired', 'done', 'dropped', 'expiring', 'sleeping'];

  return {
    mode: 'cloud',
    async load(day) {
      const [userSnap, cardSnap, daySnap] = await Promise.all([
        getDoc(userRef),
        getDocs(query(cardsCol, where('status', 'in', live))),
        getDoc(dayRef(day)),
      ]);
      return {
        settings: { ...emptySettings(), ...(userSnap.data() as Partial<Settings> | undefined) },
        cards: cardSnap.docs.map((d) => d.data() as Card),
        day: { ...emptyDay(day), ...(daySnap.data() as Partial<DayDoc> | undefined) },
      };
    },
    async saveSettings(s) {
      await setDoc(userRef, s);
    },
    async saveCards(cards) {
      if (cards.length === 0) return;
      const batch = writeBatch(db);
      for (const c of cards) batch.set(doc(cardsCol, c.id), c);
      await batch.commit();
    },
    async saveDay(d) {
      await setDoc(dayRef(d.day), d);
    },
    async loadArchived() {
      const snap = await getDocs(query(cardsCol, where('status', '==', 'archived')));
      return snap.docs.map((d) => d.data() as Card);
    },
    async loadCards(ids) {
      const snaps = await Promise.all(ids.map((id) => getDoc(doc(cardsCol, id))));
      return snaps.filter((s) => s.exists()).map((s) => s.data() as Card);
    },
  };
}

const LS = 'kickstart.v1';

interface LocalData {
  settings: Settings;
  cards: Record<string, Card>;
  days: Record<Day, DayDoc>;
}

export function localBackend(): Backend {
  const read = (): LocalData => {
    try {
      const raw = localStorage.getItem(LS);
      if (raw) return JSON.parse(raw) as LocalData;
    } catch {
      /* fall through to a fresh store */
    }
    return { settings: emptySettings(), cards: {}, days: {} };
  };
  const write = (d: LocalData) => {
    try {
      localStorage.setItem(LS, JSON.stringify(d));
    } catch {
      /* storage full or blocked: keep working in memory */
    }
  };
  const data = read();

  return {
    mode: 'local',
    async load(day) {
      return {
        settings: { ...emptySettings(), ...data.settings },
        cards: Object.values(data.cards).filter((c) => c.status !== 'archived'),
        day: { ...emptyDay(day), ...data.days[day] },
      };
    },
    async saveSettings(s) {
      data.settings = s;
      write(data);
    },
    async saveCards(cards) {
      for (const c of cards) data.cards[c.id] = c;
      write(data);
    },
    async saveDay(d) {
      data.days[d.day] = d;
      write(data);
    },
    async loadArchived() {
      return Object.values(data.cards).filter((c) => c.status === 'archived');
    },
    async loadCards(ids) {
      return ids.map((id) => data.cards[id]).filter((c): c is Card => !!c);
    },
  };
}
