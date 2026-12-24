'use strict';

/**
 * Normalize a URL to a Site (lowercase hostname).
 * Returns null for non-strings, unparseable input, non-http(s) protocols,
 * URLs with a username or password, or an empty hostname. Never throws.
 * @param {unknown} url
 * @returns {string | null}
 */
function normalizeSite(url) {
  if (typeof url !== 'string') return null;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname;
  if (!host) return null;
  return host.toLowerCase();
}

/**
 * True when value is already a normalized Site.
 * @param {unknown} value
 * @returns {boolean}
 */
function isSite(value) {
  if (typeof value !== 'string' || value === '') return false;
  return normalizeSite('http://' + value + '/') === value;
}

/**
 * Split each text part into lines, dropping every line inside ``` fences
 * (fence lines included). Fence state is tracked per text part.
 * @param {unknown} result
 * @returns {string[][]}
 */
function visibleLines(result) {
  const out = [];
  const content = result && typeof result === 'object' ? result.content : undefined;
  if (!Array.isArray(content)) return out;
  for (const part of content) {
    if (!part || typeof part !== 'object' || part.type !== 'text' || typeof part.text !== 'string') continue;
    const lines = [];
    let fenced = false;
    for (const raw of part.text.split(/\r?\n/)) {
      if (raw.trimStart().startsWith('```')) {
        fenced = !fenced;
        continue;
      }
      if (!fenced) lines.push(raw);
    }
    out.push(lines);
  }
  return out;
}

/**
 * Yield the body lines of every section whose heading matches `heading`.
 * A section runs until the next line starting with "### ".
 * @param {string[][]} parts
 * @param {RegExp} heading
 * @returns {string[][]}
 */
function sections(parts, heading) {
  const found = [];
  for (const lines of parts) {
    let body = null;
    for (const line of lines) {
      if (line.startsWith('### ')) {
        if (body) found.push(body);
        body = heading.test(line) ? [] : null;
        continue;
      }
      if (body) body.push(line);
    }
    if (body) found.push(body);
  }
  return found;
}

// Accepts "### Page" and older "### Page state"; not "### Pages".
const PAGE_HEADING = /^### Page(\s|$)/;
const TABS_HEADING = /^### Open tabs\s*$/;
// browser_tabs list puts its rows under "### Result"; only trusted with {tabs:true},
// because other tools (e.g. run_code_unsafe) put page-controlled output there.
const TABS_OR_RESULT_HEADING = /^### (Open tabs|Result)\s*$/;
const PAGE_URL_PREFIX = '- Page URL: ';

/**
 * Extract the active tab URL from a Playwright MCP tool result.
 * Looks first at a column-0 "- Page URL: " line in a "### Page" section, then at
 * the "(current)" line of the "### Open tabs" section (or, with {tabs:true}, of a
 * "### Result" section as produced by browser_tabs). Lines inside ``` fences
 * are ignored. Never throws.
 * @param {unknown} result
 * @param {{tabs?: boolean}} [options]
 * @returns {{found: true, url: string} | {found: false}}
 */
function extractPageUrl(result, { tabs = false } = {}) {
  try {
    const parts = visibleLines(result);
    for (const body of sections(parts, PAGE_HEADING)) {
      for (const line of body) {
        if (!line.startsWith(PAGE_URL_PREFIX)) continue;
        const url = line.slice(PAGE_URL_PREFIX.length).trim();
        if (url) return { found: true, url };
      }
    }
    for (const body of sections(parts, tabs ? TABS_OR_RESULT_HEADING : TABS_HEADING)) {
      for (const line of body) {
        if (!line.startsWith('- ') || !line.includes('(current)')) continue;
        const trimmed = line.trimEnd();
        if (!trimmed.endsWith(')')) continue;
        const open = trimmed.lastIndexOf('](');
        if (open < 0) continue;
        const url = trimmed.slice(open + 2, -1).trim();
        if (url) return { found: true, url };
      }
    }
  } catch {
    // fall through
  }
  return { found: false };
}

/** Tracks Current_Site per Browser_Server. Missing entry means unknown. */
class SiteTracker {
  constructor() {
    /** @type {Map<string, string | null>} */
    this.sites = new Map();
  }

  /** @param {string} server @returns {string | null} */
  get(server) {
    const site = this.sites.get(server);
    return site === undefined ? null : site;
  }

  /** @param {string} server @param {string | null} site */
  set(server, site) {
    this.sites.set(server, isSite(site) ? /** @type {string} */ (site) : null);
  }

  /**
   * Update Current_Site from a tool result.
   * @param {string} server
   * @param {string} action
   * @param {unknown} result
   */
  observe(server, action, result) {
    const page = extractPageUrl(result, { tabs: action === 'tabs' });
    if (page.found) this.set(server, normalizeSite(page.url));
    else if (action === 'tabs') this.set(server, null);
  }

  reset() {
    this.sites.clear();
  }
}

module.exports = { normalizeSite, isSite, extractPageUrl, SiteTracker };
