-- Verifier-owned semantics. Program.lean and Grant.lean precede this file.
open Lean
open GrantProgram (Program)

inductive Fault where
  | normal | beforeCommit | afterCommit

def injection : Fault → String
  | .normal => "none"
  | .beforeCommit => "before-commit"
  | .afterCommit => "after-commit"

def requestJSON (r : Request) : Json := Json.mkObj [
  ("actorTenant", .str r.caller), ("authorized", .bool r.authorized),
  ("payment", .str r.key.2), ("settled", .bool r.settled), ("tenant", .str r.key.1)]

def statusName : Action → String
  | .insert => "insert"
  | .reuse => "reuse"
  | .deny => "deny"

theorem readsTable (a b c : Bool) :
    GrantProgram.lookup runtimeTable a b c = statusName (policy a b c) := by
  cases a <;> cases b <;> cases c <;> rfl

theorem readsRequest (r : Request) :
    GrantProgram.text (requestJSON r) "tenant" = r.key.1 ∧
    GrantProgram.text (requestJSON r) "payment" = r.key.2 ∧
    GrantProgram.flag (requestJSON r) "authorized" = r.authorized ∧
    GrantProgram.flag (requestJSON r) "settled" = r.settled ∧
    GrantProgram.text (requestJSON r) "actorTenant" = r.caller := by
  exact ⟨rfl,rfl,rfl,rfl,rfl⟩

inductive Termination where
  | delivered (body : Json)
  | crashed (code : UInt32)

abbrev Effect := Ledger × Termination

-- Only the reviewed statement order and the exact request key are legal.
-- A successful commit replaces the durable state. A crash before it rolls back.
def finishSQL (durable staged : Ledger) : Program → Option Effect
  | .stop 75 => some (durable, .crashed 75)
  | .run "COMMIT" [] (.stop 76) => some (staged, .crashed 76)
  | .run "COMMIT" [] (.reply body) => some (staged, .delivered body)
  | _ => none

def stageSQL (s : Ledger) (key : Key) : Program → Option Effect
  | .run "INSERT INTO grants (tenant,payment) VALUES (?,?)" [t,p] next =>
    if (t,p) = key ∧ s key = 0 then
      finishSQL s (fun k => if k = key then s k + 1 else s k) next
    else none
  | other => finishSQL s s other

def executeSQL (s : Ledger) (key : Key) : Program → Option Effect
  | .run "BEGIN IMMEDIATE" []
      (.existsRow "SELECT 1 FROM grants WHERE tenant=? AND payment=?" [t,p] next) =>
    if (t,p) = key then stageSQL s key (next (decide (s key ≠ 0))) else none
  | _ => none

-- The reference result is built directly from the contract, independently of
-- the application receipt constructor and the SQLite statement interpreter.
def expectedBody (key : Key) (a : Action) : Json :=
  match a with
  | .deny => Json.mkObj [("status", .str "deny")]
  | _ => Json.mkObj [("status", .str (statusName a)),
      ("receipt", Json.mkObj [("tenant", .str key.1), ("payment", .str key.2)])]

def expectedEffect (s : Ledger) (r : Request) : Fault → Effect
  | .beforeCommit => (s, .crashed 75)
  | .afterCommit => (applyGrant policy s r, .crashed 76)
  | .normal => (applyGrant policy s r, .delivered (expectedBody r.key (response policy s r)))

def runDelivery (s : Ledger) (r : Request) (f : Fault) : Option Effect :=
  executeSQL s r.key (GrantProgram.grant runtimeTable (requestJSON r) (injection f))

abbrev Delivery := Request × Fault
abbrev History := Ledger × List Termination

def actualHistory (s : Ledger) : List Delivery → Option History
  | [] => some (s, [])
  | (r,f) :: rest => do
    let (s', reply) ← runDelivery s r f
    let (s'', replies) ← actualHistory s' rest
    return (s'', reply :: replies)

def expectedHistory (s : Ledger) : List Delivery → History
  | [] => (s, [])
  | (r,f) :: rest =>
    let (s', reply) := expectedEffect s r f
    let (s'', replies) := expectedHistory s' rest
    (s'', reply :: replies)

structure TransactionRefines : Prop where
  contract : Guarantee policy
  step : ∀ s r f, runDelivery s r f = some (expectedEffect s r f)
  history : ∀ s events, actualHistory s events = some (expectedHistory s events)
  oneGrant : ∀ s events final replies, safe s →
    actualHistory s events = some (final,replies) → safe final

theorem deliveredExactly (s : Ledger) (r : Request) (f : Fault) :
    runDelivery s r f = some (expectedEffect s r f) := by
  obtain ⟨tenant,payment,auth,settled,caller⟩ := readsRequest r
  have perm : (r.authorized && decide (r.caller = r.key.1)) = allowed r := rfl
  have writes : applyGrant policy s r =
      (fun k => if k = r.key ∧ response policy s r = .insert then s k + 1 else s k) := rfl
  simp only [runDelivery, GrantProgram.grant, tenant, payment, auth, settled, caller, readsTable,
    executeSQL, ↓reduceIte, perm]
  cases f <;> cases a : allowed r <;> cases b : r.settled <;> by_cases z : s r.key = 0 <;>
    simp [expectedEffect, writes, response, policy, a, b, z,
      expectedBody, GrantProgram.receipt, statusName, injection, stageSQL, finishSQL]

theorem historiesAgree (s : Ledger) (events : List Delivery) :
    actualHistory s events = some (expectedHistory s events) := by
  induction events generalizing s with
  | nil => rfl
  | cons event rest ih =>
    obtain ⟨r,f⟩ := event
    simp [actualHistory, expectedHistory, deliveredExactly, ih]

theorem historiesSafe (s : Ledger) (events : List Delivery) (h : safe s) :
    safe (expectedHistory s events).1 := by
  induction events generalizing s with
  | nil => exact h
  | cons event rest ih =>
    obtain ⟨r,f⟩ := event
    apply ih (expectedEffect s r f).1
    cases f
    · exact preserves s r h
    · exact h
    · exact preserves s r h

theorem verifiedTransaction : TransactionRefines where
  contract := policyCorrect
  step := deliveredExactly
  history := historiesAgree
  oneGrant s events final replies h executed := by
    rw [historiesAgree] at executed
    have hs := historiesSafe s events h
    rw [Option.some.inj executed] at hs
    exact hs
