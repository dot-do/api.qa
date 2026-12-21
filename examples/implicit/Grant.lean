-- This challenge is owned by the verifier. Each request models one atomic decision.
-- Lost replies introduce retries. A crash before commit is a stuttering step.
inductive Action where
  | deny | insert | reuse
  deriving DecidableEq

abbrev Key := String × String
abbrev Ledger := Key → Nat
abbrev Table := Bool → Bool → Bool → Action

structure Request where
  key : Key
  caller : String
  authorized : Bool
  settled : Bool

def allowed (r : Request) : Bool :=
  r.authorized && decide (r.caller = r.key.1)

def eligible (r : Request) : Bool := allowed r && r.settled

def policy (authorized settled seen : Bool) : Action :=
  if authorized && settled then (if seen then .reuse else .insert) else .deny

def response (t : Table) (s : Ledger) (r : Request) : Action :=
  t (allowed r) r.settled (decide (s r.key ≠ 0))

def applyGrant (t : Table) (s : Ledger) (r : Request) : Ledger :=
  fun k => if k = r.key ∧ response t s r = .insert then s k + 1 else s k

def safe (s : Ledger) : Prop := ∀ k, s k ≤ 1

structure Guarantee (t : Table) : Prop where
  oneGrant : ∀ (s : Ledger) (rs : List Request), safe s → safe (rs.foldl (applyGrant t) s)
  success : ∀ s r, safe s → eligible r = true → applyGrant t s r r.key = 1
  retry : ∀ s r, applyGrant t (applyGrant t s r) r = applyGrant t s r
  isolated : ∀ s r k, k ≠ r.key → applyGrant t s r k = s k
  refused : ∀ s r, eligible r = false → response t s r = .deny ∧ applyGrant t s r = s
  decisions : t = policy

theorem unchanged (s : Ledger) (r : Request) (k : Key) (h : k ≠ r.key) :
    applyGrant policy s r k = s k := by
  simp [applyGrant, h]

theorem atKey (s : Ledger) (r : Request) :
    applyGrant policy s r r.key = if eligible r && decide (s r.key = 0) then 1 else s r.key := by
  unfold applyGrant response policy
  rw [← eligible]
  by_cases e : eligible r = true <;> by_cases z : s r.key = 0 <;>
    simp [e, z]

theorem preserves (s : Ledger) (r : Request) (h : safe s) : safe (applyGrant policy s r) := by
  intro k
  by_cases eq : k = r.key
  · subst k
    rw [atKey]
    split
    · exact Nat.le_refl _
    · exact h _
  · rw [unchanged s r k eq]
    exact h k

theorem policyCorrect : Guarantee policy where
  oneGrant s rs h := by
    induction rs generalizing s with
    | nil => exact h
    | cons r rest ih => exact ih _ (preserves s r h)
  success s r h e := by
    have bound := h r.key
    rw [atKey]
    by_cases z : s r.key = 0
    · simp [e, z]
    · simp [z]
      omega
  retry s r := by
    funext k
    by_cases eq : k = r.key
    · subst k
      rw [atKey, atKey]
      cases e : eligible r <;> by_cases z : s r.key = 0 <;> simp [z]
    · exact unchanged _ _ _ eq
  isolated := unchanged
  refused s r no := by
    have deny : response policy s r = .deny := by
      unfold response policy
      rw [← eligible, no]
      rfl
    exact ⟨deny, by funext k; simp [applyGrant, deny]⟩
  decisions := rfl

theorem refines (t : Table) (agreement : t = policy) : Guarantee t := by
  rw [agreement]
  exact policyCorrect
