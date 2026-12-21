-- Append to the verifier's --transaction --challenge. The ledger starts empty.
-- Each request is authorized for its own tenant and settled. First commit loses
-- its reply. The next request completes normally. Only grant effects are modeled.
namespace OrderRetry

def paid (k : Key) : Request := ⟨k, k.1, true, true⟩

def attemptPair (a b : Key) := actualHistory (fun _ => 0)
  [(paid a, .afterCommit), (paid b, .normal)]

-- Inspect the returned status and the final grant counts at the two keys.
def observe (a b : Key) : Option (String × Nat × Nat) :=
  match attemptPair a b with
  | some (s, [.crashed 76, .delivered j]) =>
    some (GrantProgram.text j "status", s a, s b)
  | _ => none

theorem observedPair (a b : Key) :
    observe a b = some ((if a = b then "reuse" else "insert"), 1, 1) := by
  unfold observe attemptPair
  rw [verifiedTransaction.history]
  by_cases h : a = b
  · subst b
    simp [expectedHistory, expectedEffect, applyGrant, response, policy, allowed, paid]
    <;> rfl
  · simp [expectedHistory, expectedEffect, applyGrant, response, policy, allowed, paid, h, Ne.symm h]
    <;> rfl

-- An order here is the independently identified purchase, including its tenant.
-- The binding maps that order and a delivery attempt to a (tenant, payment) key.
variable {Order Attempt : Type} [DecidableEq Order]

def Correct (bind : Order → Attempt → Key) : Prop :=
  ∀ a i b j, observe (bind a i) (bind b j) =
    some ((if a = b then "reuse" else "insert"), 1, 1)

def Exact (bind : Order → Attempt → Key) : Prop :=
  ∀ a i b j, bind a i = bind b j ↔ a = b

theorem composition (bind : Order → Attempt → Key) : Correct bind ↔ Exact bind := by
  constructor
  · intro pass a i b j
    have test := pass a i b j
    rw [observedPair] at test
    by_cases same : a = b <;> by_cases eq : bind a i = bind b j <;>
      simp_all
  · intro exactKey a i b j
    rw [observedPair]
    simp only [exactKey a i b j]

-- An injective payment assignment, independent of delivery, discharges the rule.
theorem reusable (paymentFor : Order → Key) (distinct : Function.Injective paymentFor) :
    Correct (fun (o : Order) (_ : Attempt) => paymentFor o) := by
  apply (composition _).mpr
  intro a _ b _
  exact ⟨fun h => distinct h, fun h => congrArg paymentFor h⟩

-- Two order issuers can independently assign the same local order number.
-- A channel can relay an order without becoming the issuer. The attempt
-- string can change on redelivery or when switching channels.
inductive Issuer where
  | first | second
  deriving DecidableEq

structure Purchase where
  tenant : String
  issuer : Issuer
  localId : String
  deriving DecidableEq

def reference (o : Purchase) : Key :=
  let tag := match o.issuer with
    | .first => 'A'
    | .second => 'B'
  (o.tenant, String.mk (tag :: o.localId.data))

def byOrder (o : Purchase) (_ : String) := reference o
def byAttempt (o : Purchase) (i : String) : Key := (o.tenant, i)
def byTenant (o : Purchase) (_ : String) : Key := (o.tenant, "shared")
def byLocalId (o : Purchase) (_ : String) : Key := (o.tenant, o.localId)

theorem acceptsOrder : Correct byOrder := by
  apply reusable reference
  rintro ⟨t, issuer, i⟩ ⟨u, other, j⟩ eq
  cases issuer <;> cases other <;> simp [reference] at eq
  all_goals
    obtain ⟨rfl, same⟩ := eq
    rw [String.ext same]

theorem rejectsAttempt : ¬ Correct byAttempt := by
  intro h
  let o : Purchase := ⟨"T", .first, "O1"⟩
  have eq := ((composition byAttempt).mp h o "P1" o "P2").mpr rfl
  simp [byAttempt] at eq

theorem rejectsTenant : ¬ Correct byTenant := by
  intro h
  have eq := ((composition byTenant).mp h
    ⟨"T", .first, "O1"⟩ "P1" ⟨"T", .first, "O2"⟩ "P2").mp rfl
  simp at eq

theorem rejectsLocalId : ¬ Correct byLocalId := by
  intro h
  have eq := ((composition byLocalId).mp h
    ⟨"T", .first, "O1"⟩ "P1" ⟨"T", .second, "O1"⟩ "P2").mp rfl
  simp at eq

end OrderRetry

#print axioms OrderRetry.composition
#print axioms OrderRetry.reusable
#print axioms OrderRetry.acceptsOrder
#print axioms OrderRetry.rejectsAttempt
#print axioms OrderRetry.rejectsTenant
#print axioms OrderRetry.rejectsLocalId
