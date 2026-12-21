-- Append to the checked purchase-key challenge. This is a model of
-- settlement. A receipt denotes ALL original terms and the paid order.
-- The caller has checked the purchase reference, actor and input equality.
namespace Settlement

inductive Decision where
  | deny | charge | recover
  deriving DecidableEq

-- Current authority, existing settlement, eligibility to spend again.
abbrev Table := Bool → Bool → Bool → Decision

def required : Table := fun active paid eligible =>
  if !active then .deny else if paid then .recover else if eligible then .charge else .deny

inductive Stop where
  | beforeCommit | lostReply | normal
  deriving DecidableEq

inductive Outcome where
  | interrupted | denied | charged (receipt : String) | recovered (receipt : String)
  deriving DecidableEq

structure Call where
  purchase : Purchase
  active : Bool
  eligible : Bool
  proposed : String
  stop : Stop

-- Count debit effects separately from stored receipt identities. Overwriting
-- a receipt on a second debit must never make a duplicate look like one.
abbrev Book := Purchase → Option String × Nat

def empty : Book := fun _ => (none, 0)

def debit (s : Book) (p : Purchase) (id : String) : Book :=
  fun k => if k = p then (some id, (s k).2 + 1) else s k

def step (t : Table) (s : Book) (r : Call) : Book × Outcome :=
  if r.stop = .beforeCommit then (s, .interrupted) else
  let entry := s r.purchase
  let finish (book : Book) (reply : Outcome) :=
    (book, if r.stop = .lostReply then .interrupted else reply)
  match t r.active entry.1.isSome r.eligible with
  | .deny => finish s .denied
  | .charge => finish (debit s r.purchase r.proposed) (.charged r.proposed)
  | .recover => finish s (entry.1.elim .denied .recovered)

def run (t : Table) (s : Book) : List Call → Book
  | [] => s
  | r :: rs => run t (step t s r).1 rs

def Safe (s : Book) : Prop :=
  ∀ k, (s k).2 = if (s k).1.isSome then 1 else 0

def Preserved (s s' : Book) : Prop :=
  ∀ k id, (s k).1 = some id → s' k = s k

theorem effect (s : Book) (r : Call) :
    (step required s r).1 = s ∨
    ((s r.purchase).1 = none ∧ (step required s r).1 = debit s r.purchase r.proposed) := by
  cases e : (s r.purchase).1 <;> cases a : r.active <;> cases b : r.eligible <;>
    cases c : r.stop <;> simp [step, required, e, a, b, c]

theorem each (s : Book) (r : Call) (h : Safe s) :
    Safe (step required s r).1 ∧ Preserved s (step required s r).1 := by
  rcases effect s r with unchanged | ⟨fresh, charged⟩
  · rw [unchanged]
    exact ⟨h, fun _ _ _ => rfl⟩
  rw [charged]
  constructor
  · intro k
    by_cases eq : k = r.purchase
    · subst k
      have zero := h r.purchase
      simp [fresh] at zero
      simp [debit, zero]
    · simpa [debit, eq] using h k
  · intro k id paid
    have diff : k ≠ r.purchase := by
      intro eq
      subst k
      simp [fresh] at paid
    simp [debit, diff]

theorem history (s : Book) (calls : List Call) (h : Safe s) :
    Safe (run required s calls) ∧ Preserved s (run required s calls) := by
  induction calls generalizing s with
  | nil => exact ⟨h, fun _ _ _ => rfl⟩
  | cons r rs ih =>
    obtain ⟨safe, unchanged⟩ := each s r h
    obtain ⟨last, kept⟩ := ih _ safe
    refine ⟨last, ?_⟩
    intro k id present
    have saved := unchanged k id present
    have still : ((step required s r).1 k).1 = some id := by rw [saved, present]
    exact (kept k id still).trans saved

theorem recover (s : Book) (p : Purchase) (id next : String) (eligible : Bool)
    (paid : (s p).1 = some id) :
    step required s ⟨p, true, eligible, next, .normal⟩ = (s, .recovered id) := by
  simp [step, required, paid]

-- A durable checkout survives an interrupted reply with the original receipt.
-- The second grant reply is observed from the checked Lean grant program.
def Pair (t : Table) : Prop :=
  ∀ (a b : Purchase) (i j one two : String),
  let first := step t empty ⟨a, true, true, one, .lostReply⟩
  let second := step t first.1 ⟨b, true, true, two, .normal⟩
  first.2 = .interrupted ∧
  second.2 = (if a = b then .recovered one else .charged two) ∧
  second.1 a = (some one, 1) ∧
  second.1 b = (some (if a = b then one else two), 1) ∧
  OrderRetry.observe (selected a i) (selected b j) =
    some ((if a = b then "reuse" else "insert"), 1, 1)

theorem pair : Pair required := by
  intro a b i j one two
  have grant := verifiedBinding a i b j
  by_cases same : a = b
  · subst b
    simp [step, required, debit, empty, grant]
  · simp [step, required, debit, empty, same, Ne.symm same, grant]

def Refusals (t : Table) : Prop :=
  (∀ s p eligible next,
    step t s ⟨p, false, eligible, next, .normal⟩ = (s, .denied)) ∧
  (∀ s p next, (s p).1 = none →
    step t s ⟨p, true, false, next, .normal⟩ = (s, .denied)) ∧
  (∀ s p active eligible next,
    step t s ⟨p, active, eligible, next, .beforeCommit⟩ = (s, .interrupted))

theorem refusals : Refusals required := by
  refine ⟨fun _ _ _ _ => rfl, ?_, fun _ _ _ _ _ => rfl⟩
  intro s p next unpaid
  simp [step, required, unpaid]

def Guarantee (t : Table) : Prop :=
  t = required ∧
  (∀ s calls, Safe s → Safe (run t s calls) ∧ Preserved s (run t s calls)) ∧
  (∀ s p id next eligible, (s p).1 = some id →
    step t s ⟨p, true, eligible, next, .normal⟩ = (s, .recovered id)) ∧
  Refusals t ∧ Pair t

theorem certify (t : Table) (h : t = required) : Guarantee t := by
  subst t
  exact ⟨rfl, history, recover, refusals, pair⟩

end Settlement
