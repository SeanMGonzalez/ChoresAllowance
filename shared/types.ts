// Data model shared by the web app and Cloud Functions.
// Firestore layout:
//   users/{uid}                                 -> UserDoc (written only by Cloud Functions)
//   familyCodes/{code}                          -> { familyId }  (kid login code lookup)
//   parentInvites/{code}                        -> { familyId, expiresAt, usedBy? }
//   kidGoogleEmails/{email}                     -> { familyId, memberId }  (kid Google sign-in lookup)
//   families/{fid}                              -> Family
//   families/{fid}/members/{memberId}           -> Member
//   families/{fid}/chores/{choreId}             -> Chore
//   families/{fid}/instances/{instanceId}       -> ChoreInstance (one per kid per occurrence)
//   families/{fid}/instances/{id}/messages/{m}  -> ChatMessage (AI helper conversation)
//   families/{fid}/payouts/{periodKey}__{kidId} -> Payout

/** 0 = Sunday … 6 = Saturday. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type Role = "parent" | "kid";
export type PeriodType = "week" | "month";

export interface UserDoc {
  familyId: string;
  memberId: string;
  role: Role;
}

export interface Family {
  name: string;
  /** Short code kids type on the tablet login screen. */
  familyCode: string;
  /** IANA timezone, e.g. "America/Los_Angeles". All chore dates are in this zone. */
  timezone: string;
  period: PeriodType;
  /** 0 = Sunday, 1 = Monday. */
  weekStartsOn: Weekday;
  currency: string;
  /** Total points a kid can earn per period; the allowance is spread across them. */
  targetPoints: number;
}

export interface Member {
  id: string;
  name: string;
  role: Role;
  uid?: string;
  /** Kids only: login name. */
  username?: string;
  /** Kids only: their own Google account, if a parent linked one. */
  googleEmail?: string;
  /** Kids only: Firebase uid of that Google account once they've signed in with it. */
  googleUid?: string;
  /** Kids only: full allowance for one period if every chore is approved. */
  allowance?: number;
  /** Kids only: age, so the AI helper can pitch its explanations right. */
  age?: number;
  emoji: string;
  color: string;
}

export type Frequency = "daily" | "weekly" | "once";

export interface Chore {
  id: string;
  title: string;
  /** What "done" looks like. The AI helper uses this to explain rejections. */
  description: string;
  /** Effort, 1-10. Points are derived from this; parents never set points directly. */
  weight: number;
  frequency: Frequency;
  /** daily: which days of the week (0=Sun..6=Sat). Empty/undefined = every day. */
  days?: number[];
  /** weekly: how many times per week. */
  timesPerWeek?: number;
  /** once: the YYYY-MM-DD date it is due. */
  dueDate?: string;
  /** Kid member ids. */
  assignedTo: string[];
  active: boolean;
}

export type InstanceStatus = "todo" | "submitted" | "approved" | "rejected" | "excused";

export interface Submission {
  at: number;
  note?: string;
  photoPath?: string;
}

export interface Review {
  at: number;
  byMemberId: string;
  byName: string;
  note?: string;
  photoPaths?: string[];
}

export interface ChoreInstance {
  id: string;
  choreId: string;
  kidId: string;
  periodKey: string;
  /** YYYY-MM-DD; for weekly chores, the last day of the window. */
  dueDate: string;
  /** For weekly chores, the first day it can be done. Equal to dueDate for daily chores. */
  availableFrom: string;
  title: string;
  description: string;
  weight: number;
  status: InstanceStatus;
  submission?: Submission | null;
  review?: Review | null;
  attempts: number;
}

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  at: number;
  byMemberId?: string;
  /** Who asked (user messages), so everyone can see whether the kid or a parent asked. */
  byName?: string;
  byRole?: Role;
  /** "opener": the helper started the conversation because someone tapped 🤖. */
  kind?: "opener";
  /** For openers: the chore's state when it was said, so a change triggers a fresh one. */
  contextKey?: string;
}

export interface Payout {
  kidId: string;
  periodKey: string;
  amount: number;
  paidAt: number;
  byName: string;
}
