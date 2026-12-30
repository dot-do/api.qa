/* The script for every page. scripts/build-site.mjs turns it into public/_site/site.js. */
import './setup.js'
import './cells.js'
import './kit.js'
import './field.js'
import { asks } from './asks.js'
window.AX.asks = asks
import './qa.js'
