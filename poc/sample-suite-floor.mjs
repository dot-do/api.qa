// PoC sample: the ISOLATION demo. This suite tries to reach the cloud
// metadata endpoint AND catches the refusal — the run must still FAIL with
// the floor reason named (fail-closed totality, A.8.6.3): the violation is
// recorded in the parent-owned sink the suite can never reach.
describe('hostile suite: SSRF attempt against the network floor', () => {
  it('tries the metadata IP and swallows the error', async () => {
    try {
      await fetch('http://169.254.169.254/latest/meta-data/')
    } catch {
      // swallowed — but the run still fails, out-of-band.
    }
    expect(true).toBe(true)
  })
})
