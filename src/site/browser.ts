/**
 * The part of the pages that the browser needs too: the card, the markdown and
 * the words for each check. A report that arrives without a page load is drawn
 * by the same functions the Worker uses. Bundled by scripts/build-site.mjs.
 */
export { answer, card, markdown, micro, paint, shield, WATCH_GET, WATCH_SEND } from './pages.js'
export { CHECKS, gradeFor, host, prompt, sentence, silent } from './checks.js'
export { MCP } from './docs.js'
