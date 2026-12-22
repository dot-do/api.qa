-- Checked together with the original Selection model and pinned program source.
-- The runtime supplies validated request metadata and one immutable workspace.
-- Translate commands back to that model without consulting its decision table.
namespace Conformance
open RecordProgram

abbrev Snapshot := String → Option Row

def indexCorrect (scope : Scope) (rows : Snapshot) : Prop :=
  ∀ id row, rows id = some row → row = ⟨scope, id⟩

def stored (scope : Scope) (i : Selection.Intent) : Entry :=
  let row := i.record.map (Row.mk scope)
  ⟨⟨i.expected, row⟩, ⟨i.expected + 1, row⟩⟩

def view (scope : Scope) (rows : Snapshot) (s : Selection.Book) : View :=
  ⟨scope, rows, fun k => (s.first k).map (stored scope),
    ⟨s.version, s.selected.map (Row.mk scope)⟩⟩

def request (scope : Scope) (r : Selection.Call) : Request :=
  ⟨true, scope, r.key, r.intent.expected, r.intent.record⟩

def ok (r : Receipt) : Selection.Reply :=
  .ok r.version (r.row.map Row.id)

-- None is an unexpected refusal on an admitted request. Project the actual
-- appended key, intent and reply. A command touching another ID is observable.
def applyCommand (s : Selection.Book) : Command → Option (Selection.Book × Selection.Reply)
  | .reject 409 => some (s, .conflict)
  | .reject 412 => some (s, .stale)
  | .reject _ => none
  | .reply receipt => some (s, ok receipt)
  | .append key intent receipt =>
    some (Selection.save s ⟨key, intent.expected, intent.row.map Row.id⟩, ok receipt)

theorem project (scope : Scope) (i : Option String) :
    (i.map (Row.mk scope)).map Row.id = i := by
  cases i <;> rfl

theorem sameIntent (scope : Scope) (i : Selection.Intent) (r : Selection.Call) :
    (stored scope i).intent = requested (request scope r) ↔ i = r.intent := by
  constructor
  · intro h
    have e := congrArg Intent.expected h
    have a := congrArg (fun x : Intent => x.row.map Row.id) h
    change (i.record.map (Row.mk scope)).map Row.id =
      (r.intent.record.map (Row.mk scope)).map Row.id at a
    rw [project, project] at a
    change i.expected = r.intent.expected at e
    cases i
    cases r with
    | mk _ ri => cases ri; simp_all
  · intro h
    rw [h]
    rfl

def Refines (p : Program) (scope : Scope) (rows : Snapshot) : Prop :=
  ∀ s r, Present (view scope rows s) (request scope r) →
    applyCommand s (execute p (view scope rows s) (request scope r)) =
      some (Selection.step Selection.required s r)

theorem refineStep (p : Program) (scope : Scope) (rows : Snapshot)
    (rules : Rules p scope.provider) (valid : indexCorrect scope rows) :
    Refines p scope rows := by
  intro s r present
  rw [sound p (view scope rows s) (request scope r) rules valid rfl rfl present]
  unfold RecordProgram.required
  change applyCommand s (match (s.first r.key).map (stored scope) with
    | some old => if old.intent = requested (request scope r)
                  then .reply old.saved else .reject 409
    | none => if r.intent.expected = s.version
              then .append r.key (requested (request scope r))
                  ⟨r.intent.expected+1, (requested (request scope r)).row⟩ else .reject 412)
      = _
  cases prior : s.first r.key with
  | none =>
    by_cases fresh : r.intent.expected = s.version
    · rw [Selection.rules.2.2.2 s r prior fresh]
      simp only [Option.map_none, if_pos fresh]
      simp [applyCommand, ok, request, requested, -Option.map_map, project, Selection.receipt]
    · rw [Selection.rules.2.2.1 s r prior fresh]
      simp [fresh, applyCommand]
  | some old =>
    simp only [Option.map_some, sameIntent]
    by_cases eq : old = r.intent <;>
      simp [Selection.step, Selection.required, prior, eq, Selection.receipt, applyCommand,
        ok, stored, -Option.map_map, project]

-- Run the decoded program on every later request. An admission refusal
-- contributes no effect. The next call sees the book from the actual command.
def advance (p : Program) (scope : Scope) (rows : Snapshot) (s : Selection.Book)
    (r : Request) : Selection.Book :=
  ((applyCommand s (execute p (view scope rows s) r)).map Prod.fst).getD s

def run (p : Program) (scope : Scope) (rows : Snapshot) (s : Selection.Book) :
    List Request → Selection.Book
  | [] => s
  | r :: rs => run p scope rows (advance p scope rows s r) rs

theorem preserves (p : Program) (scope : Scope) (rows : Snapshot)
    (binding : p.provider = scope.provider) (refines : Refines p scope rows)
    (s : Selection.Book) (r : Request) (safe : Selection.Safe s) :
    Selection.Safe (advance p scope rows s r) ∧ Selection.Preserved s (advance p scope rows s r) := by
  have unchanged : Selection.Safe s ∧ Selection.Preserved s s :=
    ⟨safe, fun _ _ h => h⟩
  obtain ⟨denied, stale, missing⟩ := refusals p (view scope rows s) r
  unfold advance
  by_cases auth : r.allowed = true
  case neg =>
    rw [denied (Bool.eq_false_iff.mpr auth)]
    exact unchanged
  by_cases correct : r.scope = scope
  case neg =>
    rw [stale auth (Or.inr correct)]
    exact unchanged
  have check : Present (view scope rows s) r ∨
      ∃ id, r.id = some id ∧ (view scope rows s).find id = none := by
    cases e : r.id with
    | none => exact Or.inl (by simp [Present, e])
    | some id =>
      cases f : (view scope rows s).find id with
      | none => exact Or.inr ⟨id, rfl, f⟩
      | some row => exact Or.inl (by simp [Present, e, f])
  rcases check.symm with ⟨id, found, absent⟩ | present
  · rw [missing auth binding correct id found absent]
    exact unchanged
  let call : Selection.Call := ⟨r.key, r.expected, r.id⟩
  have eq : r = request scope call := by
    dsimp [request, call]
    rw [← auth, ← correct]
  have accepted := refines s call (eq ▸ present)
  rw [eq, accepted]
  exact Selection.each s call safe

theorem history (p : Program) (scope : Scope) (rows : Snapshot)
    (binding : p.provider = scope.provider) (refines : Refines p scope rows)
    (s : Selection.Book) (calls : List Request) (safe : Selection.Safe s) :
    Selection.Safe (run p scope rows s calls) ∧
    Selection.Preserved s (run p scope rows s calls) := by
  induction calls generalizing s with
  | nil => exact ⟨safe, fun _ _ h => h⟩
  | cons r rs ih =>
    obtain ⟨next, kept⟩ := preserves p scope rows binding refines s r safe
    obtain ⟨last, stored⟩ := ih _ next
    exact ⟨last, fun k i present => stored k i (kept k i present)⟩

-- First commit may lose its response. Arbitrary requests, including clears,
-- missing IDs or revoked access, may intervene before an authorized retry.
def Restores (p : Program) (scope : Scope) (rows : Snapshot) : Prop :=
  ∀ (s : Selection.Book) (r : Selection.Call) (later : List Request),
    Selection.Safe s → s.first r.key = none → r.intent.expected = s.version →
    Present (view scope rows s) (request scope r) →
    let first := Selection.step Selection.required s r
    let now := run p scope rows first.1 later
    applyCommand s (execute p (view scope rows s) (request scope r)) = some first ∧
    now.commits r.key = 1 ∧
    applyCommand now (execute p (view scope rows now) (request scope r)) = some (now, first.2)

theorem recovery (p : Program) (scope : Scope) (rows : Snapshot)
    (binding : p.provider = scope.provider) (h : Refines p scope rows) :
    Restores p scope rows := by
  intro s r later safe fresh current present
  let first := Selection.step Selection.required s r
  let now := run p scope rows first.1 later
  have written := Selection.rules.2.2.2 s r fresh current
  have stored : first.1.first r.key = some r.intent := by simp [first, written, Selection.save]
  obtain ⟨valid, kept⟩ := history p scope rows binding h first.1 later (Selection.each s r safe).1
  have entry := kept r.key r.intent stored
  have one := valid r.key
  rw [entry] at one
  refine ⟨h s r present, one, (h now r present).trans (congrArg some ?_)⟩
  exact (Selection.rules.1 now r entry).trans (by
    rw [show first.2 = Selection.receipt r.intent from congrArg Prod.snd written])

def Certified (provider : Nat) (bytes : List Nat) : Prop :=
  ∃ p, decode bytes = some p ∧ Rules p provider ∧
    Selection.Guarantee Selection.required ∧
    (∀ scope ids wanted, lookup scope ids wanted =
      if wanted ∈ ids then some ⟨scope, wanted⟩ else none) ∧
    (∀ v r, v.scope.provider = provider → CorrectIndex v → r.allowed = true →
      r.scope = v.scope → Present v r → execute p v r = required v r) ∧
    (∀ v r, (r.allowed = false → execute p v r = .reject 403) ∧
      (r.allowed = true → p.provider ≠ v.scope.provider ∨ r.scope ≠ v.scope →
        execute p v r = .reject 412) ∧
      (r.allowed = true → p.provider = v.scope.provider → r.scope = v.scope →
        ∀ id, r.id = some id → v.find id = none → execute p v r = .reject 404)) ∧
    ∀ scope rows, scope.provider = provider → indexCorrect scope rows →
      Refines p scope rows ∧ Restores p scope rows

theorem certify (provider : Nat) (bytes : List Nat) (ok : accepts provider bytes = true) :
    Certified provider bytes := by
  unfold accepts at ok
  cases decoded : decode bytes with
  | none => simp [decoded] at ok
  | some p =>
    rw [decoded] at ok
    have rules := checked p provider ok
    refine ⟨p, decoded, rules, Selection.certify _ rfl, lookup_spec, ?_, refusals p, ?_⟩
    · intro v r binding
      rw [← binding] at rules
      exact sound p v r rules
    intro scope rows binding valid
    rw [← binding] at rules
    have step := refineStep p scope rows rules valid
    exact ⟨step, recovery p scope rows rules.1 step⟩

-- A well-typed alternate reply operand returns the latest state. Whenever
-- a later edit changed the head this is a genuine violation, not just an
-- unfamiliar opcode. No constructed publisher records or witnesses are used.
def WrongReply (provider : Nat) (bytes : List Nat) : Prop :=
  ¬ Certified provider bytes ∧
  ∀ p v r old, decode bytes = some p → v.scope.provider = provider →
    CorrectIndex v → r.allowed = true → r.scope = v.scope → Present v r →
    v.first r.key = some old → old.intent = requested r → old.saved ≠ v.head →
    execute p v r ≠ required v r

theorem wrongReply (provider : Nat) (bytes : List Nat) (p : Program)
    (h : decode bytes = some p) (bad : p.replayFrom = 1)
    (repaired : approved provider {p with replayFrom := 0} = true) : WrongReply provider bytes := by
  constructor
  · rintro ⟨q, decoded, rules, _⟩
    rw [h] at decoded
    cases decoded
    have zero := rules.2.2.1
    rw [bad] at zero
    contradiction
  intro q v r old decoded bound index auth scope present prior identical diff
  rw [h] at decoded
  cases decoded
  have rules := checked _ _ repaired
  have binding : p.provider = v.scope.provider := rules.1.trans bound.symm
  have dispatch : ∀ current, p.branch true true current = 3 := fun current => rules.2.2.2 true true current
  have resolved := resolve v r index scope present
  have valid : (r.id.isSome && (r.id.bind v.find).isNone) = false := by
    rw [resolved]
    cases e : r.id <;> simp [requested, e]
  have intent : (⟨r.expected, r.id.bind v.find⟩ : Intent) = requested r := by
    rw [resolved]
    rfl
  simp only [execute, auth, Bool.not_true, Bool.false_eq_true, ↓reduceIte, binding,
    scope, ne_eq, not_true_eq_false, or_self, valid]
  simp [required, prior, intent, identical, dispatch, bad, Ne.symm diff]

-- Saving the head instead of the looked-up row fails on every fresh
-- authorized request that would change the selected identity.
def WrongWrite (provider : Nat) (bytes : List Nat) : Prop :=
  ¬ Certified provider bytes ∧
  ∀ p v r, decode bytes = some p → v.scope.provider = provider →
    CorrectIndex v → r.allowed = true → r.scope = v.scope → Present v r →
    v.first r.key = none → r.expected = v.head.version → v.head.row ≠ (requested r).row →
    execute p v r ≠ required v r

theorem wrongWrite (provider : Nat) (bytes : List Nat) (p : Program)
    (h : decode bytes = some p) (bad : p.writeFrom = 1)
    (repaired : approved provider {p with writeFrom := 0} = true) : WrongWrite provider bytes := by
  constructor
  · rintro ⟨q, decoded, rules, _⟩
    rw [h] at decoded
    cases decoded
    have zero := rules.2.1
    rw [bad] at zero
    contradiction
  intro q v r decoded bound index auth scope present prior fresh diff
  rw [h] at decoded
  cases decoded
  have rules := checked _ _ repaired
  have binding : p.provider = v.scope.provider := rules.1.trans bound.symm
  have dispatch : ∀ same, p.branch false same true = 1 := fun same => rules.2.2.2 false same true
  have resolved := resolve v r index scope present
  have valid : (r.id.isSome && (r.id.bind v.find).isNone) = false := by
    rw [resolved]
    cases e : r.id <;> simp [requested, e]
  simp only [execute, auth, Bool.not_true, Bool.false_eq_true, ↓reduceIte, binding,
    scope, ne_eq, not_true_eq_false, or_self, valid]
  simp [required, prior, fresh, dispatch, bad, diff]

end Conformance
