// Live Firestore subscriptions and the family context every screen uses.

import { onAuthStateChanged, type User } from "firebase/auth";
import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  where,
  type QueryConstraint,
} from "firebase/firestore";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { periodFor, todayIn, type PeriodRange } from "../../shared/dates";
import type { ChatMessage, Chore, ChoreInstance, Family, Member, Payout, UserDoc } from "../../shared/types";
import { api, auth, db } from "./firebase";

export function useAuthUser(): User | null | undefined {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  return user;
}

export function useDoc<T>(path: string | null): T | null | undefined {
  const [value, setValue] = useState<T | null | undefined>(undefined);
  useEffect(() => {
    if (!path) {
      setValue(undefined);
      return;
    }
    setValue(undefined);
    return onSnapshot(
      doc(db, path),
      (s) => setValue(s.exists() ? ({ ...s.data(), id: s.id } as T) : null),
      () => setValue(null),
    );
  }, [path]);
  return value;
}

export function useCollection<T>(path: string | null, constraints: QueryConstraint[], deps: unknown[]): T[] | undefined {
  const [items, setItems] = useState<T[] | undefined>(undefined);
  useEffect(() => {
    if (!path) {
      setItems(undefined);
      return;
    }
    return onSnapshot(
      query(collection(db, path), ...constraints),
      (s) => setItems(s.docs.map((d) => ({ ...d.data(), id: d.id }) as T)),
      (err) => {
        console.error(path, err);
        setItems([]);
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  return items;
}

/** Re-renders when the family's calendar day changes. */
export function useToday(timezone: string | undefined): string {
  const tz = timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [today, setToday] = useState(() => todayIn(tz));
  useEffect(() => {
    setToday(todayIn(tz));
    const t = setInterval(() => setToday(todayIn(tz)), 60_000);
    return () => clearInterval(t);
  }, [tz]);
  return today;
}

interface FamilyCtx {
  user: User;
  userDoc: UserDoc;
  familyId: string;
  family: Family;
  members: Member[];
  kids: Member[];
  me: Member;
  chores: Chore[];
  today: string;
  period: PeriodRange;
  memberById: (id: string) => Member | undefined;
}

const Ctx = createContext<FamilyCtx | null>(null);

export function useFamily(): FamilyCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useFamily outside FamilyProvider");
  return v;
}

export function FamilyProvider({ user, userDoc, children, loading }: { user: User; userDoc: UserDoc; children: ReactNode; loading: ReactNode }) {
  const familyId = userDoc.familyId;
  const family = useDoc<Family>(`families/${familyId}`);
  const members = useCollection<Member>(`families/${familyId}/members`, [], []);
  const chores = useCollection<Chore>(`families/${familyId}/chores`, [], []);
  const today = useToday(family?.timezone);
  const period = useMemo(
    () => (family ? periodFor(today, family.period, family.weekStartsOn) : null),
    [family, today],
  );

  // Make sure this period's chores exist whenever the app opens or the period rolls over.
  useEffect(() => {
    if (period) api.syncPeriod({}).catch((e) => console.warn("sync failed", e));
  }, [period?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const value = useMemo<FamilyCtx | null>(() => {
    if (!family || !members || !chores || !period) return null;
    const me = members.find((m) => m.id === userDoc.memberId);
    if (!me) return null;
    const sorted = [...members].sort((a, b) => a.name.localeCompare(b.name));
    return {
      user,
      userDoc,
      familyId,
      family,
      members: sorted,
      kids: sorted.filter((m) => m.role === "kid"),
      me,
      chores: [...chores].sort((a, b) => a.title.localeCompare(b.title)),
      today,
      period,
      memberById: (id) => members.find((m) => m.id === id),
    };
  }, [user, userDoc, familyId, family, members, chores, today, period]);

  if (!value) return <>{loading}</>;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useInstances(periodKey: string, kidId?: string): ChoreInstance[] | undefined {
  const { familyId } = useFamily();
  const constraints = [where("periodKey", "==", periodKey), ...(kidId ? [where("kidId", "==", kidId)] : [])];
  return useCollection<ChoreInstance>(`families/${familyId}/instances`, constraints, [periodKey, kidId]);
}

export function useInstancesForPeriods(periodKeys: string[], kidId: string): ChoreInstance[] | undefined {
  const { familyId } = useFamily();
  const key = periodKeys.join(",");
  return useCollection<ChoreInstance>(
    `families/${familyId}/instances`,
    [where("kidId", "==", kidId), where("periodKey", "in", periodKeys)],
    [key, kidId],
  );
}

export function useSubmitted(): ChoreInstance[] | undefined {
  const { familyId } = useFamily();
  return useCollection<ChoreInstance>(`families/${familyId}/instances`, [where("status", "==", "submitted")], []);
}

export interface JoinRequest { id: string; uid: string; email: string; name: string; at: number }

/** Kids who asked to join this family (parents only). */
export function useJoinRequests(): JoinRequest[] | undefined {
  const { familyId, me } = useFamily();
  return useCollection<JoinRequest>(me.role === "parent" ? `families/${familyId}/joinRequests` : null, [orderBy("at")], []);
}

export interface KidInvite { id: string; email?: string; memberId?: string; usedBy?: string; expiresAt: number; createdAt?: number }

/** Kids invited by email who haven't signed in yet (parents only). */
export function usePendingInvites(): KidInvite[] | undefined {
  const { familyId, me } = useFamily();
  const all = useCollection<KidInvite>(me.role === "parent" ? "kidInvites" : null, [where("familyId", "==", familyId)], [familyId]);
  return all?.filter((i) => i.email && !i.memberId && !i.usedBy && i.expiresAt > Date.now());
}

export interface ParentInvite { id: string; email?: string; name?: string; usedBy?: string; expiresAt: number }

/** Partners invited by email who haven't joined yet (parents only). */
export function usePendingPartnerInvites(): ParentInvite[] | undefined {
  const { familyId, me } = useFamily();
  const all = useCollection<ParentInvite>(me.role === "parent" ? "parentInvites" : null, [where("familyId", "==", familyId)], [familyId]);
  return all?.filter((i) => i.email && !i.usedBy && i.expiresAt > Date.now());
}

export function useMessages(instanceId: string): (ChatMessage & { id: string })[] | undefined {
  const { familyId } = useFamily();
  return useCollection<ChatMessage & { id: string }>(`families/${familyId}/instances/${instanceId}/messages`, [orderBy("at")], [instanceId]);
}

export function usePayouts(kidId?: string): Payout[] | undefined {
  const { familyId } = useFamily();
  return useCollection<Payout>(`families/${familyId}/payouts`, kidId ? [where("kidId", "==", kidId)] : [], [kidId]);
}
