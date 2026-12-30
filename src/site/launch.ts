/**
 * What the service can do today. The pages promise a few things that are still
 * being built, so each has a switch. While a switch is off, the page says the
 * honest version instead. Turn one on when its line below is true, and the page
 * goes back to the full design. test/site.test.ts covers both.
 *
 * docs/new-site.md has the details and the line numbers.
 */
export interface Launch {
  /** GET /offers/attested-run has a checkoutUrl that takes a payment. Off: the paid plans' buttons send an email. */
  checkout: boolean
  /** /monitors needs a secret to read, change or delete one, and never shows where alerts go. Off: people email to set one up. */
  monitors: boolean
  /** The version of `autonomous-qa` on npm can `rejudge` a report from this checker. Off: that command isn't shown. */
  rejudge: boolean
  /** The public key is at a fixed address and verifyAttestation() accepts no other. Off: we don't say a changed report can't be signed. */
  publishedKey: boolean
}

export const LAUNCH: Launch = {
  checkout: false,
  monitors: false,
  rejudge: false,
  publishedKey: false,
}
