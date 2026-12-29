import type { GoogleChange } from './google.ts'

// All instants are Unix milliseconds. Coverage uses [start, end), with minute precision.
export type Doctor = { id: string; name: string; color: 'blue' | 'violet' | 'teal' | 'orange' | 'rose' | 'indigo' }
export type Team = { name: string; zone: string; anchor: string; handoff: string; firstHandoff?: number; doctors: Doctor[] }
export type Leg = { from: string; to: string; start: number; end: number }
export type Span = { doctor: string; start: number; end: number; requestId?: string }
export type Proposal = {
  kind: 'trade' | 'correction' | 'cancel'
  legs: Leg[]
  note: string
  targetId?: string
  returnFor?: string
  urgent?: boolean
  draftId?: string
}
export type Vote = { actor: string; at: number; decision: 'approve' | 'decline' }
export type Request = Proposal & {
  id: string
  imported?: true
  createdAt: number
  author: string
  affected: string[]
  votes: Vote[]
  status: 'pending' | 'approved' | 'declined' | 'withdrawn' | 'stale' | 'superseded'
  closedAt?: number
  replacedBy?: string
}
export type Credit = {
  id: string; requestId: string; leg: number; from: string; to: string
  minutes: number; due: number; posted: number; reversalOf?: string
}
export type Balance = { debtor: string; creditor: string; minutes: number }
export type Audit = {
  id: string; requestId: string; actor: string | null; at: number
  event: 'imported' | 'proposed' | 'approved' | 'declined' | 'withdrawn' | 'applied' | 'stale' | 'credited' | 'reversed' | 'superseded'
  detail: string
}
export type Ledger = { requests: Request[]; credits: Credit[]; history: Audit[] }
export type Action =
  | { type: 'propose'; proposal: Proposal }
  | { type: 'approve' | 'decline' | 'withdraw'; id: string }
export type Command = Action
  | { type: 'requestGoogle'; id: string; version: number; cover?: string }
  | { type: 'dismissGoogle'; id: string }
export type GoogleReview = GoogleChange & {
  review?: { options: { cover?: string; proposal: Proposal }[]; conflicts: string[]; message?: string }
}
export type Publication = {
  mode: 'demo' | 'off' | 'google'
  status: 'disabled' | 'queued' | 'current' | 'error'
  lastSync: number | null
  message?: string
  calendars: { doctor: string; url: string }[]
  sharedDoctors?: string[]
  addressSavedDoctors?: string[]
}
export type OrganizerMember = {
  id: string
  name: string
  active: boolean
  inviteExpires: number | null
  resetExpires: number | null
  email: string | null
  googleShared: boolean
  pushDevices: number
}
export type Snapshot = Ledger & {
  team: Team; actor: string; demo: boolean; now: number
  version: number; spans: Span[]; balances: Balance[]
  publication: Publication
  isOrganizer?: boolean
  googleChanges?: GoogleReview[]
  reviewAvailable?: boolean
  startingDrafts?: { id: string; title: string; legs: Leg[] }[]
}
export type Entry = { demo: boolean; doctors: Doctor[] }
