export type Interval = { start: number; end: number }

export type GoogleChange = {
  id: string
  doctor: string
  before?: Interval
  after?: Interval
  detectedAt: number
  resolution?: { actor: string; at: number; requestId?: string }
}
