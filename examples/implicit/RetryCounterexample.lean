-- Only for the verifier's negative control. The test changes the reply on a
-- reuse to "insert" while leaving the decision table, SQL and ledger intact.
theorem counterexample : ¬ TransactionRefines := by
  intro h
  let s : Ledger := fun _ => 1
  let r : Request := { key := ("A","P"), caller := "A", authorized := true, settled := true }
  obtain ⟨tenant,payment,auth,settled,caller⟩ := readsRequest r
  have bad := h.step s r .normal
  simp only [runDelivery, GrantProgram.grant, tenant, payment, auth, settled, caller, readsTable,
    executeSQL, ↓reduceIte] at bad
  simp [r, s, injection, policy, response, allowed, GrantProgram.receipt, stageSQL,
    finishSQL, expectedEffect, expectedBody, statusName] at bad
  have different := congrArg (fun j => GrantProgram.text j "status") bad.2
  change "insert" = "reuse" at different
  contradiction

#print axioms counterexample
