'use strict';

const {execFileSync} = require('node:child_process');
const fs = require('node:fs');

const MAX_CANDIDATES = 5;
const SEARCH_PER_PAGE = 20;
const SEARCH_TIMEOUT_MS = 15000;
const MAX_INPUT_TITLE_LEN = 300;
const MAX_TITLE_LEN = 160;
const MAX_LABEL_LEN = 50;
const MAX_LABELS = 10;
const MAX_TOKEN_LEN = 40;
const MAX_QUERY_LEN = 240;

const REPO_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9_.-]+$/;
const ISO_DATE_RE = /^(\d{4}-\d{2}-\d{2})(?:$|[T ])/;
// Strip pasted GitHub query fragments as noise (the tokenizer already excludes `:`).
const SEARCH_QUALIFIER_RE =
  /(?:^|[\s(])(?:repo|org|user|is|in|no|author|assignee|mentions|commenter|involves|label|milestone|sort|created|updated|closed|merged|base|head|archived|locked|draft|linked|comments|reactions|project|team|review|reason):(?:"[^"]*"|[^\s)]+)/gi;
// Strip control/format chars (including zero-width, BiDi, BOM, Unicode tags),
// lone surrogates, variation selectors, and invisible filler code points.
const UNSAFE_UNICODE_RE =
  /[\p{Cc}\p{Cf}\p{Cs}\p{Variation_Selector}\u034F\u17B4\u17B5\u115F\u1160\u2800\u3164\uFFA0]/gu;

// Always blocked from search terms regardless of stopword edits.
const GITHUB_SEARCH_OPERATORS = new Set(['and', 'or', 'not']);

// OS, browser, assistive-tech, and tool proper nouns that stay as normal search
// terms rather than hijacking the anchor from a component name.
const NON_ANCHOR_PROPER_NOUNS = new Set([
  'android',
  'chrome',
  'chromium',
  'codepen',
  'codesandbox',
  'devtools',
  'edge',
  'firefox',
  'github',
  'graphql',
  'ios',
  'ipad',
  'ipados',
  'iphone',
  'javascript',
  'jaws',
  'linux',
  'macbook',
  'macos',
  'nextjs',
  'nodejs',
  'nvda',
  'playwright',
  'safari',
  'stackblitz',
  'storybook',
  'tailwindcss',
  'talkback',
  'typescript',
  'voiceover',
  'webkit',
  'windows'
]);

const STOPWORDS = new Set([
  'a',
  'ability',
  'about',
  'actual',
  'add',
  'adobe',
  'after',
  'all',
  'allow',
  'also',
  'although',
  'an',
  'any',
  'are',
  'arent',
  'aria',
  'as',
  'at',
  'be',
  'because',
  'been',
  'before',
  'behavior',
  'being',
  'between',
  'both',
  'browser',
  'bug',
  'but',
  'by',
  'can',
  'cannot',
  'cant',
  'change',
  'component',
  'components',
  'could',
  'couldnt',
  'current',
  'currently',
  'did',
  'didnt',
  'do',
  'does',
  'doesnt',
  'dont',
  'during',
  'each',
  'error',
  'expected',
  'feature',
  'first',
  'fix',
  'for',
  'from',
  'get',
  'hadnt',
  'has',
  'hasnt',
  'have',
  'havent',
  'here',
  'how',
  'if',
  'im',
  'in',
  'instead',
  'into',
  'is',
  'isnt',
  'issue',
  'issues',
  'it',
  'its',
  'ive',
  'just',
  'let',
  'like',
  'make',
  'makes',
  'may',
  'more',
  'need',
  'needs',
  'new',
  'no',
  'now',
  'of',
  'on',
  'one',
  'only',
  'option',
  'other',
  'out',
  'over',
  'package',
  'possible',
  'problem',
  'rac',
  'react',
  'react-aria',
  'react-aria-components',
  'react-spectrum',
  'react-stately',
  'regression',
  'reproduce',
  'reproduction',
  'request',
  'right',
  'rsp',
  's2',
  'same',
  'see',
  'should',
  'shouldnt',
  'some',
  'spectrum',
  'steps',
  'still',
  'support',
  'than',
  'that',
  'the',
  'their',
  'them',
  'then',
  'there',
  'these',
  'they',
  'theyre',
  'theyve',
  'this',
  'those',
  'through',
  'to',
  'unable',
  'under',
  'up',
  'use',
  'used',
  'using',
  'v3',
  'version',
  'very',
  'want',
  'was',
  'wasnt',
  'way',
  'we',
  'were',
  'werent',
  'weve',
  'what',
  'when',
  'where',
  'which',
  'while',
  'who',
  'why',
  'will',
  'with',
  'without',
  'wont',
  'work',
  'working',
  'works',
  'would',
  'wouldnt',
  'you',
  'youll',
  'your',
  'youre',
  'youve'
]);

function isValidRepo(repo) {
  if (typeof repo !== 'string' || !REPO_RE.test(repo)) {
    return false;
  }
  const [, name] = repo.split('/');
  return name !== '.' && name !== '..';
}

function getApiBase() {
  try {
    const apiBase = new URL(process.env.GITHUB_API_URL || 'https://api.github.com');
    return {
      origin: apiBase.origin.toLowerCase(),
      basePath: apiBase.pathname.replace(/\/+$/, '').toLowerCase()
    };
  } catch {
    return null;
  }
}

function isExpectedRepositoryUrl(repositoryUrl, repo, apiBase = getApiBase()) {
  if (!apiBase || typeof repositoryUrl !== 'string' || !repositoryUrl) {
    return false;
  }
  try {
    const parsed = new URL(repositoryUrl);
    return (
      parsed.protocol === 'https:' &&
      !parsed.username &&
      !parsed.password &&
      !parsed.search &&
      !parsed.hash &&
      parsed.origin.toLowerCase() === apiBase.origin &&
      parsed.pathname.toLowerCase() === `${apiBase.basePath}/repos/${repo.toLowerCase()}`
    );
  } catch {
    return false;
  }
}

function formatIsoDate(value) {
  if (typeof value !== 'string') {
    return '';
  }
  const match = ISO_DATE_RE.exec(value);
  if (!match) {
    return '';
  }
  const datePart = match[1];
  const parsed = new Date(`${datePart}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(datePart)
    ? datePart
    : '';
}

function sanitizeText(value, maxLen) {
  if (!value || maxLen <= 0) {
    return '';
  }
  const cleaned = String(value).replace(UNSAFE_UNICODE_RE, ' ').replace(/\s+/g, ' ').trim();
  const chars = Array.from(cleaned);
  if (chars.length <= maxLen) {
    return cleaned;
  }
  return (
    chars
      .slice(0, maxLen - 1)
      .join('')
      .trimEnd() + '…'
  );
}

function isCodeIdentifier(token) {
  if (token.length < 3 || NON_ANCHOR_PROPER_NOUNS.has(token.toLowerCase())) {
    return false;
  }
  return (
    /^[a-z]+[A-Z][A-Za-z0-9]*$/.test(token) ||
    /^[A-Z][a-z0-9]+[A-Z][A-Za-z0-9]*$/.test(token) ||
    /^[A-Z]{3,}[a-z]{2,}[A-Za-z0-9]*$/.test(token) ||
    /^[A-Za-z]+_[A-Za-z0-9_]+$/.test(token)
  );
}

function extractTitleTerms(title) {
  const bounded = String(title || '')
    .slice(0, MAX_INPUT_TITLE_LEN)
    .normalize('NFC');
  const cleaned = bounded
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(SEARCH_QUALIFIER_RE, ' ')
    .replace(/#[0-9]+\b/g, ' ')
    // Strip possessive "'s"/"'S" (Table's -> Table) and pronoun contractions (I'd -> "")
    // before joining remaining contractions (doesn't -> doesnt).
    .replace(/(\p{L})['’][sS](?![\p{L}\p{N}_])/gu, '$1')
    .replace(
      /(?<![\p{L}\p{N}_-])(?:i|you|we|they|he|she|it|that|there|who|what)['’](?:d|ll|re|ve|m)(?![\p{L}\p{N}_])/giu,
      ' '
    )
    .replace(/(\p{L})['’](\p{L}+)/gu, '$1$2');

  const seen = new Set();
  const codeIds = [];
  const midSentenceCaps = [];
  const terms = [];
  let firstTermIsExplicitTag = false;

  for (const match of cleaned.matchAll(/\p{L}[\p{L}\p{N}_-]{1,}/gu)) {
    const rawToken = match[0];
    const token = rawToken.replace(/[-_]+$/, '');
    if (token.length < 2 || token.length > MAX_TOKEN_LEN) {
      continue;
    }
    const lower = token.toLowerCase();
    if (GITHUB_SEARCH_OPERATORS.has(lower) || STOPWORDS.has(lower) || seen.has(lower)) {
      continue;
    }
    seen.add(lower);

    if (terms.length === 0) {
      const before = cleaned.slice(0, match.index);
      const after = cleaned.slice(match.index + rawToken.length);
      firstTermIsExplicitTag =
        /@[A-Za-z0-9_-]+\/$/.test(before) || (/\[[^\]]*$/.test(before) && /^[^[]*\]/.test(after));
    }

    if (isCodeIdentifier(token)) {
      codeIds.push(token);
    } else if (/^[A-Z][a-z][A-Za-z0-9]*$/.test(token) && !NON_ANCHOR_PROPER_NOUNS.has(lower)) {
      midSentenceCaps.push(token);
    }
    terms.push(token);
  }

  // Prefer explicit code identifiers (e.g. ComboBox, usePress). Fall back to a mid-sentence
  // proper noun (e.g. Dialog in "Cannot select text inside Dialog") only when the first term is
  // neither capitalized nor an explicit package/bracket tag (e.g. "@react-aria/table" or "[table]"),
  // so a trailing or post-tag capitalized word never overrides a leading component name.
  const firstIsExplicitLead =
    terms.length > 0 && (/^\p{Lu}/u.test(terms[0]) || firstTermIsExplicitTag);
  const anchor = codeIds[0] || (!firstIsExplicitLead && midSentenceCaps[0]) || null;
  const rest = anchor ? terms.filter(t => t !== anchor) : terms;
  return {anchor, rest, terms};
}

function fitGroup(prefix, terms, separator, wrapMultiple) {
  const chosen = [];
  for (const term of terms) {
    const next = [...chosen, term];
    const group =
      wrapMultiple && next.length > 1 ? `(${next.join(separator)})` : next.join(separator);
    if (prefix.length + group.length > MAX_QUERY_LEN) {
      continue;
    }
    chosen.push(term);
  }
  return chosen;
}

function buildTitleGroupQuery(base, lead, otherTerms) {
  // Cap at 4 OR clauses to keep queries focused and avoid noisy broad matches.
  const clauses = otherTerms.slice(0, 4).map(t => `${t} in:title`);
  const prefix = `${base} ${lead} in:title AND `;
  const fitted = fitGroup(prefix, clauses, ' OR ', true);
  if (fitted.length === 0) {
    return null;
  }
  const group = fitted.length === 1 ? fitted[0] : `(${fitted.join(' OR ')})`;
  return `${prefix}${group}`;
}

function buildSearchQueries(repo, extracted) {
  if (!isValidRepo(repo)) {
    throw new Error('Invalid repository format');
  }
  const {anchor, rest, terms} = extracted;
  // Require at least two distinct meaningful terms so we never run single-word noise searches.
  if (terms.length < 2) {
    return [];
  }

  const base = `repo:${repo} is:issue is:open`;
  const queries = [];

  if (anchor) {
    const titleQuery = buildTitleGroupQuery(base, anchor, rest);
    if (titleQuery) {
      queries.push(titleQuery);
    }

    const bodyPrefix = `${base} ${anchor} AND `;
    const bodyTerms = fitGroup(bodyPrefix, rest.slice(0, 4), ' OR ', true);
    if (bodyTerms.length > 0) {
      const group = bodyTerms.length === 1 ? bodyTerms[0] : `(${bodyTerms.join(' OR ')})`;
      queries.push(`${bodyPrefix}${group}`);
    }
  } else {
    const titleQuery = buildTitleGroupQuery(base, terms[0], terms.slice(1));
    if (titleQuery) {
      queries.push(titleQuery);
    }

    const focusedPrefix = `${base} `;
    const focused = fitGroup(focusedPrefix, terms.slice(0, 3), ' AND ', false);
    if (focused.length >= 2) {
      queries.push(`${focusedPrefix}${focused.join(' AND ')}`);
    }
  }

  return queries;
}

function runGitHubIssueSearch(query) {
  const params = new URLSearchParams({
    q: query,
    per_page: String(SEARCH_PER_PAGE),
    advanced_search: 'true'
  });
  const raw = execFileSync('gh', ['api', '--method', 'GET', `search/issues?${params}`], {
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
    timeout: SEARCH_TIMEOUT_MS,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed.items) ? parsed.items : [];
}

function extractSafeDiagnosticDetail(err) {
  if (!err || typeof err !== 'object') {
    return '';
  }
  const stderr =
    typeof err.stderr === 'string'
      ? err.stderr
      : Buffer.isBuffer(err.stderr)
        ? err.stderr.toString('utf8')
        : '';
  const httpMatch =
    /\bHTTP\s+([45]\d{2})\b/.exec(stderr) ||
    /\bHTTP\s+([45]\d{2})\b/.exec(String(err.message || ''));
  if (httpMatch) {
    return ` (http ${httpMatch[1]})`;
  }
  if (typeof err.code === 'string' && /^[A-Z0-9_]{2,24}$/.test(err.code)) {
    return ` (${err.code})`;
  }
  return '';
}

function filterCandidates(issue, repo, rawItems, seen = new Set(), limit = MAX_CANDIDATES) {
  if (!isValidRepo(repo)) {
    throw new Error('Invalid repository format');
  }
  const apiBase = getApiBase();
  const candidates = [];
  const issueNumber = issue && issue.number;

  for (const item of rawItems) {
    if (candidates.length >= limit) {
      break;
    }
    if (!item || !Number.isSafeInteger(item.number) || item.number <= 0) {
      continue;
    }
    if (item.number === issueNumber || item.pull_request || item.state !== 'open') {
      continue;
    }
    if (!isExpectedRepositoryUrl(item.repository_url, repo, apiBase)) {
      continue;
    }
    if (seen.has(item.number)) {
      continue;
    }
    const title = sanitizeText(item.title, MAX_TITLE_LEN);
    if (!title) {
      continue;
    }
    seen.add(item.number);

    candidates.push({
      number: item.number,
      title,
      labels: (Array.isArray(item.labels) ? item.labels : [])
        .map(l =>
          typeof l === 'string'
            ? sanitizeText(l, MAX_LABEL_LEN)
            : l && typeof l.name === 'string'
              ? sanitizeText(l.name, MAX_LABEL_LEN)
              : ''
        )
        .filter(Boolean)
        .slice(0, MAX_LABELS),
      created_at: formatIsoDate(item.created_at)
    });
  }

  return candidates;
}

function findCandidateDuplicates(issue, repo, searchFn = runGitHubIssueSearch) {
  const extracted = extractTitleTerms(issue && issue.title);
  const queries = buildSearchQueries(repo, extracted);
  if (queries.length === 0) {
    return {
      status: 'skipped',
      query_count: 0,
      candidates: []
    };
  }

  const seen = new Set();
  const candidates = [];
  let queryCount = 0;

  for (const query of queries) {
    try {
      const items = searchFn(query);
      queryCount += 1;
      if (Array.isArray(items)) {
        const remaining = MAX_CANDIDATES - candidates.length;
        candidates.push(...filterCandidates(issue, repo, items, seen, remaining));
      }
      if (candidates.length >= MAX_CANDIDATES) {
        return {
          status: 'ok',
          query_count: queryCount,
          candidates
        };
      }
    } catch (err) {
      const errorCode = err && err.code === 'ETIMEDOUT' ? 'search_timeout' : 'search_failed';
      const detail = extractSafeDiagnosticDetail(err);
      console.error(`candidate-duplicates: ${errorCode}${detail} on query ${queryCount + 1}`);
      if (queryCount > 0) {
        return {
          status: 'partial',
          query_count: queryCount,
          candidates,
          error: errorCode
        };
      }
      return {
        status: 'error',
        query_count: 0,
        candidates: [],
        error: errorCode
      };
    }
  }

  return {
    status: 'ok',
    query_count: queryCount,
    candidates
  };
}

function findAndWriteCandidateDuplicates({issue, repo, outputPath, searchFn}) {
  const result = findCandidateDuplicates(issue, repo, searchFn);
  fs.writeFileSync(outputPath, JSON.stringify(result, null, 2) + '\n');
  return result;
}

module.exports = {
  buildSearchQueries,
  extractTitleTerms,
  filterCandidates,
  findAndWriteCandidateDuplicates,
  findCandidateDuplicates,
  sanitizeText
};
