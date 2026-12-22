-- One private workspace, one fixed immutable edition. A record identifier
-- determines all its fields. None denotes a clear. Requests have passed
-- header parsing and validation. A step is one atomic serial transaction.
namespace Selection

inductive Decision where
  | commit | stale | replay | conflict

abbrev Table := Bool → Bool → Bool → Decision

def required : Table := fun seen same current =>
  if seen then (if same then .replay else .conflict)
  else if current then .commit else .stale

structure Intent where
  expected : Nat
  record : Option String
  deriving DecidableEq

structure Call where
  key : String
  intent : Intent

structure Book where
  version : Nat
  selected : Option String
  first : String → Option Intent
  -- Count effects separately. Overwriting a receipt cannot hide a second effect.
  commits : String → Nat

inductive Reply where
  | ok (version : Nat) (record : Option String)
  | conflict
  | stale

def receipt (i : Intent) : Reply := .ok (i.expected + 1) i.record

def save (s : Book) (r : Call) : Book where
  version := s.version + 1
  selected := r.intent.record
  first k := if k = r.key then some r.intent else s.first k
  commits k := if k = r.key then s.commits k + 1 else s.commits k

def step (t : Table) (s : Book) (r : Call) : Book × Reply :=
  let prior := s.first r.key
  match t prior.isSome (decide (prior = some r.intent)) (decide (r.intent.expected = s.version)) with
  | .commit => (save s r, .ok (s.version + 1) r.intent.record)
  | .replay => (s, prior.elim .conflict receipt)
  | .conflict => (s, .conflict)
  | .stale => (s, .stale)

def run (t : Table) (s : Book) : List Call → Book
  | [] => s
  | r :: rs => run t (step t s r).1 rs

def Safe (s : Book) : Prop :=
  ∀ k, s.commits k = if (s.first k).isSome then 1 else 0

def Preserved (s u : Book) : Prop :=
  ∀ k i, s.first k = some i → u.first k = some i

theorem effect (s : Book) (r : Call) :
    (step required s r).1 = s ∨
      (s.first r.key = none ∧ (step required s r).1 = save s r) := by
  cases prior : s.first r.key with
  | none =>
    by_cases current : r.intent.expected = s.version <;> simp [step, prior, required, current]
  | some i =>
    by_cases equal : i = r.intent <;> simp [step, prior, required, equal]

theorem each (s : Book) (r : Call) (h : Safe s) :
    Safe (step required s r).1 ∧ Preserved s (step required s r).1 := by
  rcases effect s r with unchanged | ⟨fresh, written⟩
  · rw [unchanged]
    exact ⟨h, fun _ _ present => present⟩
  rw [written]
  constructor
  · intro k
    by_cases eq : k = r.key
    · subst k
      have zero := h r.key
      simp [fresh] at zero
      simp [save, zero]
    · simpa [save, eq] using h k
  · intro k i present
    have diff : k ≠ r.key := by
      intro eq
      subst k
      simp [fresh] at present
    simp [save, diff, present]

theorem history (s : Book) (calls : List Call) (h : Safe s) :
    Safe (run required s calls) ∧ Preserved s (run required s calls) := by
  induction calls generalizing s with
  | nil => exact ⟨h, fun _ _ present => present⟩
  | cons r rs ih =>
    obtain ⟨safe, kept⟩ := each s r h
    obtain ⟨last, stored⟩ := ih _ safe
    exact ⟨last, fun k i present => stored k i (kept k i present)⟩

def Rules (t : Table) : Prop :=
  (∀ s r, s.first r.key = some r.intent → step t s r = (s, receipt r.intent)) ∧
  (∀ s r i, s.first r.key = some i → i ≠ r.intent → step t s r = (s, .conflict)) ∧
  (∀ s r, s.first r.key = none → r.intent.expected ≠ s.version → step t s r = (s, .stale)) ∧
  (∀ s r, s.first r.key = none → r.intent.expected = s.version →
    step t s r = (save s r, receipt r.intent))

theorem rules : Rules required := by
  refine ⟨?_, ?_, ?_, ?_⟩
  · intro s r prior
    simp [step, required, prior]
  · intro s r i prior diff
    simp [step, required, prior, diff]
  · intro s r prior stale
    simp [step, required, prior, stale]
  · intro s r prior current
    simp [step, required, prior, receipt, current]

-- The first reply may be lost. Arbitrarily many other accepted edits, clears,
-- failed writes or retries may intervene. Replay preserves the latest selection.
def Recovery (t : Table) : Prop :=
  ∀ (s : Book) (r : Call) (later : List Call), Safe s → s.first r.key = none →
    r.intent.expected = s.version →
    let first := step t s r
    let now := run t first.1 later
    now.commits r.key = 1 ∧ step t now r = (now, first.2)

theorem recover : Recovery required := by
  intro s r later h fresh current
  have written := rules.2.2.2 s r fresh current
  have present : (step required s r).1.first r.key = some r.intent := by simp [written, save]
  obtain ⟨safe, kept⟩ := history _ later (each s r h).1
  have stored := kept _ _ present
  have one := safe r.key
  simp [stored] at one
  exact ⟨one, (rules.1 _ r stored).trans (by rw [show (step required s r).2 =
    receipt r.intent from congrArg Prod.snd written])⟩

-- For either possible serial order, two fresh, distinct keys cannot both
-- replace the same version. This assumes the host serializes the transactions.
def Race (t : Table) : Prop :=
  ∀ (s : Book) (a b : Call), a.key ≠ b.key → s.first a.key = none → s.first b.key = none →
    a.intent.expected = s.version → b.intent.expected = s.version →
    step t (step t s a).1 b = (save s a, .stale)

theorem race : Race required := by
  intro s a b diff freshA freshB currentA currentB
  rw [rules.2.2.2 s a freshA currentA]
  apply rules.2.2.1
  · simp [save, Ne.symm diff, freshB]
  · change b.intent.expected ≠ s.version + 1
    rw [currentB]
    exact Nat.ne_of_lt (Nat.lt_succ_self _)

def Guarantee (t : Table) : Prop :=
  t = required ∧ Rules t ∧ Recovery t ∧ Race t ∧
    ∀ s calls, Safe s → Safe (run t s calls) ∧ Preserved s (run t s calls)

theorem certify (t : Table) (h : t = required) : Guarantee t := by
  subst t
  exact ⟨rfl, rules, recover, race, history⟩

end Selection
