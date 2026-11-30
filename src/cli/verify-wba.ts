import { loadBots } from '../lib/loadBots.js';
import { checkWba } from '../lib/wba.js';

const bots = loadBots(new URL('../../bots', import.meta.url).pathname);
const rows = await checkWba(bots);
if (rows.length === 0) {
  console.log('no web_bot_auth recipes to check');
  process.exit(0);
}
let hard = 0;
let soft = 0;
for (const r of rows) {
  const ok = r.issues.length === 0;
  const label = ok ? 'OK   ' : r.severity === 'soft' ? 'WARN ' : 'ERROR';
  console.log(`${label} ${r.botId} ${r.url}${ok ? '' : ` — ${r.issues.join('; ')}`}`);
  if (!ok) r.severity === 'soft' ? soft++ : hard++;
}
// Exit 1 only when a key directory is genuinely broken (404/410, DNS gone, not https, bad JSON,
// no Ed25519 key). A timeout, 403, 429 or 5xx that survived one retry exits 2: the operator's
// origin is having a bad minute, which must not turn CI red. Same contract as fetch-feeds.
if (hard > 0) process.exit(1);
if (soft > 0) {
  console.error(`${soft} key director${soft === 1 ? 'y' : 'ies'} transiently unreachable — not a broken recipe`);
  process.exit(2);
}
