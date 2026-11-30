import type { Bot } from './validateBot.js';

export type Fetcher = (url: string) => Promise<{ status: number; body: string }>;

export function validateKeyDirectoryBody(body: string): string[] {
  let doc: any;
  try {
    doc = JSON.parse(body);
  } catch {
    return ['key directory is not valid JSON'];
  }
  if (doc === null || typeof doc !== 'object' || !Array.isArray(doc.keys)) {
    return ['key directory has no "keys" array (expected an RFC 7517 JWK Set)'];
  }
  const issues: string[] = [];
  const ed = doc.keys.filter((k: any) => k && k.kty === 'OKP' && k.crv === 'Ed25519');
  if (ed.length === 0) issues.push('no Ed25519 (OKP) keys found — Web Bot Auth requires Ed25519');
  for (const k of ed) {
    if (typeof k.x !== 'string' || k.x.length === 0) issues.push('Ed25519 key missing base64url "x" coordinate');
  }
  return issues;
}

const defaultFetcher: Fetcher = async (url) => {
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(30_000), headers: { 'user-agent': 'verifiedbots-pipeline/1.0' } });
  return { status: res.status, body: await res.text() };
};

/**
 * Same rule as feeds (fetchFeeds.ts): only a status that says the URL itself is wrong is a
 * broken recipe. A timeout, a reset connection, 403, 429 or 5xx is the operator's origin
 * having a bad minute, so it is retried once and then reported as soft.
 */
const HARD_HTTP_STATUSES = new Set([400, 404, 405, 410, 414, 451]);

function isDnsFailure(e: unknown): boolean {
  for (let cur: unknown = e, depth = 0; cur instanceof Error && depth < 5; cur = cur.cause, depth++) {
    if ((cur as NodeJS.ErrnoException).code === 'ENOTFOUND') return true;
  }
  return false;
}

export type WbaRow = { botId: string; url: string; issues: string[]; severity?: 'hard' | 'soft' };

export async function checkWba(
  bots: Bot[],
  fetcher: Fetcher = defaultFetcher,
  retryDelayMs = 2_000,
): Promise<WbaRow[]> {
  const rows: WbaRow[] = [];
  for (const bot of bots) {
    for (const v of bot.verification) {
      if (v.type !== 'web_bot_auth') continue;
      const url = v.signature_agent_url;
      if (!url.startsWith('https://')) {
        rows.push({ botId: bot.id, url, issues: ['signature_agent_url must be https'], severity: 'hard' });
        continue;
      }
      rows.push({ botId: bot.id, url, ...(await checkOne(url, fetcher, retryDelayMs)) });
    }
  }
  return rows;
}

async function checkOne(
  url: string,
  fetcher: Fetcher,
  retryDelayMs: number,
): Promise<{ issues: string[]; severity?: 'hard' | 'soft' }> {
  let last: { issues: string[]; severity?: 'hard' | 'soft' } = { issues: [] };
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0 && retryDelayMs > 0) await new Promise((r) => setTimeout(r, retryDelayMs));
    try {
      const res = await fetcher(url);
      if (res.status === 200) {
        const issues = validateKeyDirectoryBody(res.body);
        return issues.length ? { issues, severity: 'hard' } : { issues };
      }
      if (HARD_HTTP_STATUSES.has(res.status)) return { issues: [`HTTP ${res.status}`], severity: 'hard' };
      last = { issues: [`HTTP ${res.status}`], severity: 'soft' };
    } catch (e) {
      const issue = `fetch failed: ${e instanceof Error ? e.message : String(e)}`;
      if (isDnsFailure(e)) return { issues: [issue], severity: 'hard' };
      last = { issues: [issue], severity: 'soft' };
    }
  }
  return last;
}
