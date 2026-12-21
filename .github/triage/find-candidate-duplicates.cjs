'use strict';

const {execFileSync} = require('node:child_process');
const fs = require('node:fs');

const MAX_CANDIDATES = 5;
const SEARCH_PER_PAGE = 20;
const SEARCH_TIMEOUT_MS = 15000;
const MAX_INPUT_TITLE_LEN = 300;
const MAX_INPUT_BODY_LEN = 4000;
const MAX_CANDIDATE_BODY_LEN = 2000;
const MAX_TITLE_LEN = 160;
const MAX_LABEL_LEN = 50;
const MAX_LABELS = 10;
const MAX_TOKEN_LEN = 40;
const MAX_QUERY_LEN = 240;
const MAX_BODY_TERMS = 6;
const BODY_TERMS_IN_QUERY2 = 2;
const FALLBACK_THRESHOLD = 3;
const MIN_DISTINCT_MATCHES = 2;
const FALLBACK_MIN_DISTINCT_MATCHES = 3;
const RRF_K = 60;
const QUERY_WEIGHTS = [1.3, 1.0, 0.75];
const COSINE_WEIGHT = 0.08;
const MIN_COSINE = 0.22;
const MIN_FALLBACK_COSINE = 0.25;

const REPO_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9_.-]+$/;
const ISO_DATE_RE = /^(\d{4}-\d{2}-\d{2})(?:$|[T ])/;
// Strip pasted GitHub query fragments as noise (the tokenizer already excludes `:`).
const SEARCH_QUALIFIER_RE =
  /(?:^|[\s(])(?:repo|org|user|is|in|no|author|assignee|mentions|commenter|involves|label|milestone|sort|created|updated|closed|merged|base|head|archived|locked|draft|linked|comments|reactions|project|team|review|reason):(?:"[^"]*"|[^\s)]+)/gi;
// Strip control/format chars (including zero-width, BiDi, BOM, Unicode tags),
// lone surrogates, variation selectors, and invisible filler code points.
const UNSAFE_UNICODE_RE =
  /[\p{Cc}\p{Cf}\p{Cs}\p{Variation_Selector}\u034F\u17B4\u17B5\u115F\u1160\u2800\u3164\uFFA0]/gu;
// Stop scanning issue bodies at template boilerplate / environment / repro sections.
const BODY_STOP_SECTION_RE =
  /^#{2,4}\s*[^\w\n]*(?:steps to reproduce|stackblitz|reproduction|version|what browsers|if other|what operating system|your company|tracking issue|environment|system info|screenshots|screen recordings)/im;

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

// Pure framing/symptom words skipped as mandatory leads and not counted as standalone subject matches.
const GENERIC_SYMPTOM_WORDS = [
  'adding',
  'allows',
  'better',
  'broken',
  'fixing',
  'improve',
  'incorrect',
  'incorrectly',
  'making',
  'missing',
  'supporting',
  'two',
  'unexpected',
  'unexpectedly',
  'wrong'
];

// Non-topic framing verbs/adjectives skipped as mandatory non-anchor leads (kept as OR clauses).
const WEAK_LEAD_WORDS = new Set([
  ...GENERIC_SYMPTOM_WORDS,
  'configuration',
  'disable',
  'enable',
  'expose',
  'prevent',
  'prevents',
  'remove',
  'setting',
  'settings',
  'update'
]);

// Generic symptom/environment words that do not satisfy strong-concept gates on their own.
const NON_SUBJECT_TERMS = new Set([...NON_ANCHOR_PROPER_NOUNS, ...GENERIC_SYMPTOM_WORDS]);

// Generic template/technical words excluded when extracting *body* terms (never from title queries).
const BODY_GENERIC = new Set([
  ...WEAK_LEAD_WORDS,
  ...NON_ANCHOR_PROPER_NOUNS,
  'app',
  'application',
  'browsers',
  'case',
  'cases',
  'code',
  'css',
  'custom',
  'data',
  'default',
  'demo',
  'description',
  'details',
  'div',
  'element',
  'elements',
  'environment',
  'example',
  'examples',
  'file',
  'files',
  'html',
  'info',
  'information',
  'item',
  'items',
  'js',
  'json',
  'jsx',
  'library',
  'line',
  'lines',
  'local',
  'mac',
  'mobile',
  'native',
  'node',
  'npm',
  'object',
  'operating',
  'options',
  'page',
  'pnpm',
  'project',
  'prop',
  'props',
  'repro',
  'result',
  'results',
  'sample',
  'sandbox',
  'screen',
  'screenshot',
  'section',
  'source',
  'span',
  'state',
  'step',
  'summary',
  'system',
  'test',
  'testing',
  'text',
  'title',
  'tracking',
  'ts',
  'tsx',
  'type',
  'types',
  'user',
  'users',
  'value',
  'values',
  'version',
  'versions',
  'video',
  'view',
  'web',
  'window',
  'workaround',
  'yarn'
]);

const GENERIC_CODE_IDS = new Set([
  'app',
  'arialabel',
  'classname',
  'datatestid',
  'demo',
  'example',
  'mycomponent',
  'onblur',
  'onchange',
  'onclick',
  'onfocus',
  'onkeydown',
  'onpress',
  'onsubmit',
  'reactelement',
  'reactnode',
  'usecallback',
  'usecontext',
  'useeffect',
  'usememo',
  'useref',
  'usestate'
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

function isHyphenatedTerm(token) {
  return (
    /^(?:data|aria)-[a-z0-9-]+$/i.test(token) ||
    (/^[a-z]{2,}-[a-z]{2,}(?:-[a-z]{2,})?$/.test(token) && token.length >= 7)
  );
}

function extractHookBase(token) {
  const match = /^use([A-Z][A-Za-z0-9]{2,})$/.exec(token);
  return match ? match[1] : null;
}

function formatSearchTerm(token) {
  return token.includes('-') ? `"${token}"` : token;
}

function cleanToken(token) {
  return String(token || '')
    .toLowerCase()
    .replace(/[-_]/g, '');
}

function tokenTrigrams(clean) {
  const grams = new Set();
  if (clean.length <= 3) {
    grams.add(clean);
    return grams;
  }
  const padded = `_${clean}_`;
  for (let i = 0; i <= padded.length - 3; i++) {
    grams.add(padded.slice(i, i + 3));
  }
  return grams;
}

function diceSimilarity(a, b) {
  if (a.size === 0 || b.size === 0) {
    return 0;
  }
  let inter = 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const gram of small) {
    if (big.has(gram)) {
      inter += 1;
    }
  }
  return (2 * inter) / (a.size + b.size);
}

// Anchored similarity: exact match, explicit hook-base match (useTab <-> Tab,
// useMenu <-> Menu for 3+ char bases), anchored prefix/prop match (ComboBox <->
// ComboBoxProps / useComboBoxState), or Dice similarity on character 3-grams.
function termsMatch(cleanA, gramsA, cleanB, gramsB, threshold = 0.7) {
  if (cleanA === cleanB) {
    return true;
  }
  const [sh, lg] = cleanA.length <= cleanB.length ? [cleanA, cleanB] : [cleanB, cleanA];
  if (
    sh.length >= 3 &&
    (lg === `use${sh}` ||
      (sh.length >= 4 && sh.length / lg.length >= 0.45 && lg.startsWith(`use${sh}`)))
  ) {
    return true;
  }
  if (sh.length < 4 || cleanA[0] !== cleanB[0]) {
    return false;
  }
  if (sh.length / lg.length >= 0.45 && lg.startsWith(sh)) {
    return true;
  }
  return diceSimilarity(gramsA, gramsB) >= threshold;
}

function isSameQueryConcept(a, b) {
  const cleanA = cleanToken(a);
  const cleanB = cleanToken(b);
  return termsMatch(cleanA, tokenTrigrams(cleanA), cleanB, tokenTrigrams(cleanB), 0.7);
}

function countDistinctConcepts(terms) {
  const unique = [];
  for (const term of terms) {
    if (!unique.some(prev => isSameQueryConcept(prev, term))) {
      unique.push(term);
    }
  }
  return unique.length;
}

function extractBodyTermEntries(body, excludeTerms = [], maxTerms = MAX_BODY_TERMS) {
  if (typeof body !== 'string' || !body.trim() || maxTerms <= 0) {
    return [];
  }
  const excludeList = Array.isArray(excludeTerms)
    ? excludeTerms
    : excludeTerms instanceof Set
      ? [...excludeTerms]
      : [];
  const excludedTerms = excludeList.map(t => String(t));

  let text = body.slice(0, MAX_INPUT_BODY_LEN).normalize('NFC');
  text = text.replace(/<!--[\s\S]*?-->/g, ' ');
  const stopMatch = BODY_STOP_SECTION_RE.exec(text);
  if (stopMatch && stopMatch.index > 60) {
    text = text.slice(0, stopMatch.index);
  }
  text = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, ' $1 ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/^#{1,6}\s+.*$/gm, ' ')
    .replace(/_No response_/gi, ' ')
    .replace(SEARCH_QUALIFIER_RE, ' ')
    .replace(/#[0-9]+\b/g, ' ')
    .replace(/\b([A-Za-z]+)n['’]t\b/gi, '$1')
    .replace(/['’](?:s|re|ve|ll|d|m)\b/gi, '');

  const candidates = [];

  function addToken(raw, baseBoost, pos) {
    const token = String(raw || '')
      .replace(/[^A-Za-z0-9_-]/g, '')
      .replace(/^[-_]+|[-_]+$/g, '');
    if (!token || token.length < 3 || token.length > MAX_TOKEN_LEN) {
      return;
    }
    if (!/^[A-Za-z]/.test(token) || /\d{3,}/.test(token) || /^[0-9a-f]{7,}$/i.test(token)) {
      return;
    }

    const lower = token.toLowerCase();
    if (
      excludedTerms.some(t => isSameQueryConcept(t, token)) ||
      STOPWORDS.has(lower) ||
      GITHUB_SEARCH_OPERATORS.has(lower) ||
      GENERIC_CODE_IDS.has(cleanToken(token))
    ) {
      return;
    }

    const code = isCodeIdentifier(token);
    const hyphen = isHyphenatedTerm(token);
    if (BODY_GENERIC.has(lower) && !code && !hyphen) {
      return;
    }

    const boost = baseBoost + (code ? 2.5 : 0) + (hyphen ? 2.5 : 0) + (token.length >= 7 ? 0.3 : 0);
    const existing = candidates.find(entry => isSameQueryConcept(entry.term, token));
    if (existing) {
      existing.freq += 1;
      existing.baseScore = Math.max(existing.baseScore, boost);
      existing.score = existing.baseScore + Math.min(existing.freq - 1, 3) * 0.9;
      if ((code || hyphen) && !existing.isCode) {
        existing.term = token;
        existing.lower = lower;
        existing.isCode = true;
      }
    } else {
      candidates.push({
        term: token,
        lower,
        baseScore: boost,
        score: boost,
        freq: 1,
        firstPos: pos,
        isCode: code || hyphen
      });
    }
  }

  for (const match of text.matchAll(/`([^`\n]{2,45})`/g)) {
    const inner = match[1].trim();
    const tagMatch = /^<\/?([A-Z][A-Za-z0-9]{2,30})\b/.exec(inner);
    if (tagMatch) {
      addToken(tagMatch[1], 3.0, match.index);
    } else if (/^[A-Za-z][A-Za-z0-9_-]{2,35}$/.test(inner)) {
      addToken(inner, 2.5, match.index);
    } else {
      for (const part of inner.split(/[^A-Za-z0-9_-]+/)) {
        if (isCodeIdentifier(part) || isHyphenatedTerm(part)) {
          addToken(part, 2.0, match.index);
        }
      }
    }
  }

  for (const match of text.matchAll(/<([A-Z][A-Za-z0-9]{2,30})(?=[\s/>])/g)) {
    addToken(match[1], 2.5, match.index);
  }

  const stripped = text.replace(/`[^`\n]*`/g, ' ');
  for (const match of stripped.matchAll(/[A-Za-z][A-Za-z0-9_-]*/g)) {
    const posBonus = match.index < 350 ? 1.0 : 0.0;
    addToken(match[0], 1.0 + posBonus, match.index);
  }

  return candidates.sort((a, b) => b.score - a.score || a.firstPos - b.firstPos).slice(0, maxTerms);
}

function extractBodyTerms(body, excludeTerms = [], maxTerms = MAX_BODY_TERMS) {
  return extractBodyTermEntries(body, excludeTerms, maxTerms).map(entry => entry.term);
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

function buildOrQuery(prefix, clauses) {
  const fitted = fitGroup(prefix, clauses, ' OR ', true);
  if (fitted.length === 0) {
    return null;
  }
  const group = fitted.length === 1 ? fitted[0] : `(${fitted.join(' OR ')})`;
  return `${prefix}${group}`;
}

function normalizeBodyEntries(bodyTerms) {
  if (!Array.isArray(bodyTerms)) {
    return [];
  }
  return bodyTerms
    .map(item => {
      if (typeof item === 'string') {
        return {
          term: item,
          lower: item.toLowerCase(),
          score: 0,
          freq: 1,
          isCode: isCodeIdentifier(item) || isHyphenatedTerm(item)
        };
      }
      return item && typeof item.term === 'string' ? item : null;
    })
    .filter(Boolean);
}

function selectLeadAndRest(extracted, bodyEntries) {
  const {anchor, terms} = extracted;
  const isStrongLead = lower => !WEAK_LEAD_WORDS.has(lower) && !NON_ANCHOR_PROPER_NOUNS.has(lower);
  let lead = anchor;
  if (!lead) {
    const strongBody = bodyEntries.find(b => isStrongLead(b.lower));
    lead =
      terms.find(t => isStrongLead(t.toLowerCase())) ||
      (strongBody ? strongBody.term : null) ||
      terms[0] ||
      (bodyEntries[0] ? bodyEntries[0].term : null);
  }
  const leadLower = lead ? lead.toLowerCase() : '';
  const restForLead = terms
    .map((term, idx) => {
      const lower = term.toLowerCase();
      const tier =
        isCodeIdentifier(term) || isHyphenatedTerm(term) ? 3 : !WEAK_LEAD_WORDS.has(lower) ? 2 : 1;
      return {term, lower, idx, tier};
    })
    .filter(
      r =>
        r.lower !== leadLower &&
        !(lead && isSameQueryConcept(lead, r.term)) &&
        !(leadLower && leadLower.includes(r.lower) && r.lower.length >= 4)
    )
    .sort((a, b) => b.tier - a.tier || a.idx - b.idx)
    .map(r => r.term);

  return {lead, leadLower, restForLead};
}

function buildLeadPrefix(base, lead, scopedToTitle = false) {
  const formatted = formatSearchTerm(lead);
  if (scopedToTitle) {
    return `${base} ${formatted} in:title AND `;
  }
  const hookBase = extractHookBase(lead);
  const expr = hookBase ? `(${formatted} OR ${formatSearchTerm(hookBase)})` : formatted;
  return `${base} ${expr} AND `;
}

function canonicalizeSearchQuery(query) {
  if (typeof query !== 'string') {
    return '';
  }
  const trimmed = query.trim();
  const match = /^(repo:\S+\s+is:issue\s+is:open)\s+(.+)$/i.exec(trimmed);
  if (!match) {
    return trimmed.toLowerCase();
  }
  const base = match[1].toLowerCase().replace(/\s+/g, ' ');
  const conjuncts = match[2]
    .split(/\s+AND\s+/)
    .map(part => {
      const s = part.trim();
      if (s.startsWith('(') && s.endsWith(')')) {
        const inner = s
          .slice(1, -1)
          .split(/\s+OR\s+/)
          .map(c => c.trim().toLowerCase())
          .sort();
        return inner.length === 1 ? inner[0] : `(${inner.join(' OR ')})`;
      }
      return s.toLowerCase();
    })
    .sort();
  return `${base} ${conjuncts.join(' AND ')}`;
}

function buildPrimaryQueryEntries(repo, extracted, bodyTerms = []) {
  if (!isValidRepo(repo)) {
    throw new Error('Invalid repository format');
  }
  const bodyEntries = normalizeBodyEntries(bodyTerms);
  const allTerms = [...extracted.terms, ...bodyEntries.map(b => b.term)];
  // Require at least two distinct concepts and one non-generic subject term.
  if (
    countDistinctConcepts(allTerms) < 2 ||
    !allTerms.some(t => !NON_SUBJECT_TERMS.has(t.toLowerCase()))
  ) {
    return [];
  }

  const base = `repo:${repo} is:issue is:open`;
  const {lead, leadLower, restForLead} = selectLeadAndRest(extracted, bodyEntries);
  if (!lead) {
    return [];
  }

  const entries = [];

  if (restForLead.length > 0) {
    const titlePrefix = buildLeadPrefix(base, lead, true);
    const titleClauses = restForLead.slice(0, 4).map(t => `${formatSearchTerm(t)} in:title`);
    const titleQuery = buildOrQuery(titlePrefix, titleClauses);
    if (titleQuery) {
      entries.push({index: 0, query: titleQuery});
    }
  }

  const q2Terms = [];
  const seenTerms = [lead];
  for (const term of restForLead.slice(0, 4)) {
    if (!seenTerms.some(prev => isSameQueryConcept(prev, term))) {
      seenTerms.push(term);
      q2Terms.push(term);
    }
  }
  let addedBody = 0;
  for (const entry of bodyEntries) {
    if (addedBody >= BODY_TERMS_IN_QUERY2) {
      break;
    }
    if (
      !seenTerms.some(prev => isSameQueryConcept(prev, entry.term)) &&
      !(leadLower && leadLower.includes(entry.lower) && entry.lower.length >= 4)
    ) {
      seenTerms.push(entry.term);
      q2Terms.push(entry.term);
      addedBody += 1;
    }
  }

  if (q2Terms.length > 0) {
    const q2Clauses = q2Terms.map(formatSearchTerm);
    const bodyPrefix = buildLeadPrefix(base, lead, false);
    const bodyQuery =
      buildOrQuery(bodyPrefix, q2Clauses) ||
      buildOrQuery(`${base} ${formatSearchTerm(lead)} AND `, q2Clauses);
    if (bodyQuery) {
      entries.push({index: 1, query: bodyQuery});
    }
  }

  return entries;
}

function buildSearchQueries(repo, extracted, bodyTerms = []) {
  return buildPrimaryQueryEntries(repo, extracted, bodyTerms).map(entry => entry.query);
}

function collectSecondaryTerms(seenTerms, titleItems, bodyItems) {
  const secondary = [];
  for (const item of titleItems) {
    if (!seenTerms.some(prev => isSameQueryConcept(prev, item.term)) && secondary.length < 3) {
      seenTerms.push(item.term);
      secondary.push(item.term);
    }
  }
  for (const b of bodyItems) {
    if (!seenTerms.some(prev => isSameQueryConcept(prev, b.term)) && secondary.length < 5) {
      seenTerms.push(b.term);
      secondary.push(b.term);
    }
  }
  return secondary;
}

function buildFallbackSpec(repo, extracted, bodyTerms = [], existingQueries = []) {
  if (!isValidRepo(repo)) {
    throw new Error('Invalid repository format');
  }
  if (extracted.terms.length === 0) {
    return null;
  }
  const bodyEntries = normalizeBodyEntries(bodyTerms);
  // Fallback-only hits must match FALLBACK_MIN_DISTINCT_MATCHES independent concepts;
  // skip running a fallback query when fewer distinct concepts exist.
  const distinctConcepts = countDistinctConcepts([
    ...extracted.terms,
    ...bodyEntries.map(b => b.term)
  ]);
  if (distinctConcepts < FALLBACK_MIN_DISTINCT_MATCHES) {
    return null;
  }

  const {lead, leadLower} = selectLeadAndRest(extracted, bodyEntries);
  if (!lead) {
    return null;
  }

  const nonLead = extracted.terms
    .map((term, idx) => ({term, lower: term.toLowerCase(), idx}))
    .filter(
      r =>
        r.lower !== leadLower && !isSameQueryConcept(lead, r.term) && !WEAK_LEAD_WORDS.has(r.lower)
    );
  const pivotCandidates = nonLead.filter(r => !NON_ANCHOR_PROPER_NOUNS.has(r.lower));

  const secondaryComp = pivotCandidates.find(
    r =>
      !BODY_GENERIC.has(r.lower) &&
      ((r.idx <= 3 && /^[A-Z][a-z][A-Za-z0-9]+$/.test(r.term)) || isCodeIdentifier(r.term))
  );

  let pivot = null;
  let pivotInTitle = false;
  let secondary = [];

  if (secondaryComp) {
    pivot = secondaryComp.term;
    const isSubOfLead = leadLower && leadLower.includes(secondaryComp.lower) && pivot.length >= 4;
    pivotInTitle = !isCodeIdentifier(pivot) && !isSubOfLead;
    const bodyPref = [...bodyEntries].sort(
      (a, b) => (b.isCode ? 1 : 0) - (a.isCode ? 1 : 0) || b.score - a.score
    );
    secondary = collectSecondaryTerms([lead, secondaryComp.term], nonLead, bodyPref);
  } else if (pivotCandidates.length >= 1 && nonLead.length >= 2) {
    pivot = pivotCandidates[0].term;
    secondary = collectSecondaryTerms([lead, pivot], nonLead, bodyEntries);
  } else if (bodyEntries.length >= 1) {
    const byFreq = [...bodyEntries].sort((a, b) => b.freq - a.freq || b.score - a.score);
    pivot = byFreq[0].term;
    const titleItems = extracted.terms
      .filter(term => !WEAK_LEAD_WORDS.has(term.toLowerCase()))
      .map(term => ({term}));
    secondary = collectSecondaryTerms([pivot], titleItems, bodyEntries);
  }

  if (!pivot || secondary.length === 0) {
    return null;
  }

  const base = `repo:${repo} is:issue is:open`;
  const clauses = secondary.map(formatSearchTerm);
  const prefix = buildLeadPrefix(base, pivot, pivotInTitle);
  const query =
    buildOrQuery(prefix, clauses) ||
    (!pivotInTitle ? buildOrQuery(`${base} ${formatSearchTerm(pivot)} AND `, clauses) : null);

  if (!query) {
    return null;
  }
  const canonicalQuery = canonicalizeSearchQuery(query);
  if (existingQueries.some(q => canonicalizeSearchQuery(q) === canonicalQuery)) {
    return null;
  }
  const pivotIsAnchor = Boolean(secondaryComp) || isCodeIdentifier(pivot);
  return {query, pivot: pivotIsAnchor ? pivot : null, lead};
}

function buildFallbackQuery(repo, extracted, bodyTerms = [], existingQueries = []) {
  const spec = buildFallbackSpec(repo, extracted, bodyTerms, existingQueries);
  return spec ? spec.query : null;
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

function normalizeCandidateItem(issue, repo, item, apiBase) {
  const issueNumber = issue && issue.number;
  if (!item || !Number.isSafeInteger(item.number) || item.number <= 0) {
    return null;
  }
  if (item.number === issueNumber || item.pull_request || item.state !== 'open') {
    return null;
  }
  if (!isExpectedRepositoryUrl(item.repository_url, repo, apiBase)) {
    return null;
  }
  const title = sanitizeText(item.title, MAX_TITLE_LEN);
  if (!title) {
    return null;
  }
  return {
    candidate: {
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
    },
    rawTitle: typeof item.title === 'string' ? item.title : '',
    rawBody: typeof item.body === 'string' ? item.body : ''
  };
}

function sliceRelevantBody(body) {
  let slice = String(body || '').slice(0, MAX_CANDIDATE_BODY_LEN);
  const stopMatch = BODY_STOP_SECTION_RE.exec(slice);
  if (stopMatch && stopMatch.index > 60) {
    slice = slice.slice(0, stopMatch.index);
  }
  return slice;
}

function tokenizeText(text) {
  if (!text) {
    return [];
  }
  const cleaned = String(text)
    .normalize('NFC')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\b([A-Za-z]+)n['’]t\b/gi, '$1')
    .replace(/['’](?:s|re|ve|ll|d|m)\b/gi, '');
  const tokens = [];
  for (const match of cleaned.matchAll(/\p{L}[\p{L}\p{N}_-]{1,40}/gu)) {
    const lower = match[0].replace(/[-_]+$/, '').toLowerCase();
    if (lower.length < 2 || STOPWORDS.has(lower)) {
      continue;
    }
    tokens.push(lower);
    if (lower.includes('-')) {
      for (const part of lower.split('-')) {
        if (part.length >= 2 && !STOPWORDS.has(part)) {
          tokens.push(part);
        }
      }
    }
  }
  return tokens;
}

function buildTextDoc(text) {
  const exact = new Set();
  const grams = new Map();
  const trigramCounts = new Map();
  for (const tok of tokenizeText(text)) {
    const clean = cleanToken(tok);
    exact.add(clean);
    if (clean.length >= 4 && !grams.has(clean)) {
      grams.set(clean, tokenTrigrams(clean));
    }
    const padded = `_${clean}_`;
    if (padded.length < 3) {
      trigramCounts.set(padded, (trigramCounts.get(padded) || 0) + 1);
      continue;
    }
    for (let i = 0; i <= padded.length - 3; i++) {
      const gram = padded.slice(i, i + 3);
      trigramCounts.set(gram, (trigramCounts.get(gram) || 0) + 1);
    }
  }
  return {exact, grams, trigramCounts};
}

function combineTrigramVec(titleGrams, bodyGrams, titleWeight) {
  const vec = new Map();
  for (const [gram, count] of titleGrams) {
    vec.set(gram, (vec.get(gram) || 0) + titleWeight * count);
  }
  for (const [gram, count] of bodyGrams) {
    vec.set(gram, (vec.get(gram) || 0) + 0.5 * Math.min(count, 3));
  }
  return vec;
}

function docMatchesTerm(clean, grams, doc, threshold = 0.57) {
  if (
    doc.exact.has(clean) ||
    (clean.length >= 3 && doc.exact.has(`use${clean}`)) ||
    (clean.length >= 6 && clean.startsWith('use') && doc.exact.has(clean.slice(3)))
  ) {
    return true;
  }
  if (clean.length < 4) {
    return false;
  }
  for (const [docClean, docGrams] of doc.grams) {
    if (termsMatch(clean, grams, docClean, docGrams, threshold)) {
      return true;
    }
  }
  return false;
}

function rankCandidates(poolEntries, issue, titleTerms, bodyEntries, fallbackAnchors = []) {
  if (poolEntries.length === 0) {
    return [];
  }

  // Collapse alias/inflection duplicates across source terms using the same anchored matcher
  // as Stage 1, preserving the strongest flags when two terms merge.
  const qTerms = [];
  const rawTerms = [
    ...titleTerms.map(term => ({term, isTitle: true})),
    ...bodyEntries.map(entry => ({term: entry.term, isTitle: false}))
  ];
  for (const item of rawTerms) {
    const lower = item.term.toLowerCase();
    const clean = cleanToken(lower);
    const grams = tokenTrigrams(clean);
    const isGeneric = NON_SUBJECT_TERMS.has(lower);
    const existing = qTerms.find(prev => termsMatch(prev.clean, prev.grams, clean, grams, 0.7));
    if (existing) {
      existing.isTitle = existing.isTitle || item.isTitle;
      existing.isGeneric = existing.isGeneric && isGeneric;
    } else {
      qTerms.push({clean, grams, isTitle: item.isTitle, isGeneric});
    }
  }

  const strongTitleCount = qTerms.filter(q => q.isTitle && !q.isGeneric).length;
  const strongTotalCount = qTerms.filter(q => !q.isGeneric).length;
  if (strongTotalCount === 0) {
    return [];
  }

  const anchorSet = fallbackAnchors.map(term => {
    const clean = cleanToken(term);
    return {clean, grams: tokenTrigrams(clean)};
  });

  const qTitleDoc = buildTextDoc(issue && issue.title);
  const qBodyDoc = buildTextDoc(sliceRelevantBody(issue && issue.body));
  const qVec = combineTrigramVec(qTitleDoc.trigramCounts, qBodyDoc.trigramCounts, 3.0);

  const docs = poolEntries.map(entry => {
    const titleDoc = buildTextDoc(entry.rawTitle);
    const bodyDoc = buildTextDoc(sliceRelevantBody(entry.rawBody));
    return {
      entry,
      titleDoc,
      bodyDoc,
      vec: combineTrigramVec(titleDoc.trigramCounts, bodyDoc.trigramCounts, 2.5)
    };
  });

  // Include query trigrams in df so query-only trigrams never receive a df=0 penalty.
  // Use pool-independent raw cosine for the minimum similarity floor (so larger pools or
  // Q3 additions cannot eject already-qualifying candidates) and IDF cosine for ranking.
  const N = Math.max(docs.length + 1, 5);
  const df = new Map();
  for (const gram of qVec.keys()) {
    df.set(gram, 1);
  }
  for (const doc of docs) {
    for (const gram of doc.vec.keys()) {
      df.set(gram, (df.get(gram) || 0) + 1);
    }
  }
  const idf = gram => Math.log(1 + (N + 1) / ((df.get(gram) || 0) + 1));
  const unit = () => 1;
  const vecNorm = (vec, weightFn) => {
    let sum = 0;
    for (const [gram, weight] of vec) {
      const tw = weight * weightFn(gram);
      sum += tw * tw;
    }
    return Math.sqrt(sum) || 1;
  };
  const cosine = (vecA, normA, vecB, weightFn) => {
    let dot = 0;
    for (const [gram, weightA] of vecA) {
      const weightB = vecB.get(gram);
      if (weightB) {
        const w = weightFn(gram);
        dot += weightA * w * (weightB * w);
      }
    }
    return dot / (normA * vecNorm(vecB, weightFn));
  };

  const qRawNorm = vecNorm(qVec, unit);
  const qRawTitleNorm = vecNorm(qTitleDoc.trigramCounts, unit);
  const qIdfNorm = vecNorm(qVec, idf);
  const qIdfTitleNorm = vecNorm(qTitleDoc.trigramCounts, idf);

  const scored = [];
  for (const doc of docs) {
    let matched = 0;
    let matchedStrong = 0;
    let matchedTitle = 0;
    let anchorMatched = false;

    for (const qt of qTerms) {
      const inTitle = docMatchesTerm(qt.clean, qt.grams, doc.titleDoc);
      const inBody = !inTitle && docMatchesTerm(qt.clean, qt.grams, doc.bodyDoc);
      if (!inTitle && !inBody) {
        continue;
      }
      matched += 1;
      if (!qt.isGeneric) {
        matchedStrong += 1;
      }
      if (inTitle && qt.isTitle) {
        matchedTitle += 1;
      }
      if (anchorSet.some(a => termsMatch(a.clean, a.grams, qt.clean, qt.grams, 0.65))) {
        anchorMatched = true;
      }
    }

    const onlyFromFallback = doc.entry.ranks.size === 1 && doc.entry.ranks.has(2);
    const requiredDistinct = onlyFromFallback
      ? FALLBACK_MIN_DISTINCT_MATCHES
      : MIN_DISTINCT_MATCHES;
    const requiredStrong = onlyFromFallback
      ? Math.min(requiredDistinct, Math.max(strongTitleCount, Math.min(2, strongTotalCount)))
      : Math.min(requiredDistinct, strongTitleCount || strongTotalCount);
    if (matched < requiredDistinct || matchedStrong < requiredStrong) {
      continue;
    }
    if (onlyFromFallback && (matchedTitle < 1 || (anchorSet.length > 0 && !anchorMatched))) {
      continue;
    }

    const rawFullCos = cosine(qVec, qRawNorm, doc.vec, unit);
    const rawTitleCos = cosine(
      qTitleDoc.trigramCounts,
      qRawTitleNorm,
      doc.titleDoc.trigramCounts,
      unit
    );
    if (Math.max(rawFullCos, rawTitleCos) < (onlyFromFallback ? MIN_FALLBACK_COSINE : MIN_COSINE)) {
      continue;
    }

    const fullCos = cosine(qVec, qIdfNorm, doc.vec, idf);
    const titleCos = cosine(
      qTitleDoc.trigramCounts,
      qIdfTitleNorm,
      doc.titleDoc.trigramCounts,
      idf
    );
    let rrf = 0;
    for (const [queryIndex, rank] of doc.entry.ranks.entries()) {
      rrf += (QUERY_WEIGHTS[queryIndex] || 0.75) / (RRF_K + rank);
    }
    const score = rrf + COSINE_WEIGHT * (0.6 * fullCos + 0.4 * titleCos);
    scored.push({candidate: doc.entry.candidate, score, firstOrder: doc.entry.firstOrder});
  }

  scored.sort((a, b) => b.score - a.score || a.firstOrder - b.firstOrder);
  return scored.slice(0, MAX_CANDIDATES).map(item => item.candidate);
}

function findCandidateDuplicates(issue, repo, searchFn = runGitHubIssueSearch) {
  const extracted = extractTitleTerms(issue && issue.title);
  const bodyEntries = extractBodyTermEntries(issue && issue.body, extracted.terms);
  const primaryQueries = buildPrimaryQueryEntries(repo, extracted, bodyEntries);
  if (primaryQueries.length === 0) {
    return {
      status: 'skipped',
      query_count: 0,
      candidates: []
    };
  }

  const apiBase = getApiBase();
  const byNumber = new Map();
  let queryCount = 0;
  let firstOrder = 0;

  function runAndIngest(queryIndex, query) {
    const items = searchFn(query);
    queryCount += 1;
    if (!Array.isArray(items)) {
      return;
    }
    let rank = 0;
    for (const item of items) {
      const normalized = normalizeCandidateItem(issue, repo, item, apiBase);
      if (!normalized) {
        continue;
      }
      rank += 1;
      const num = normalized.candidate.number;
      let entry = byNumber.get(num);
      if (!entry) {
        entry = {
          candidate: normalized.candidate,
          rawTitle: normalized.rawTitle,
          rawBody: normalized.rawBody,
          ranks: new Map(),
          firstOrder: firstOrder++
        };
        byNumber.set(num, entry);
      }
      if (!entry.ranks.has(queryIndex)) {
        entry.ranks.set(queryIndex, rank);
      }
    }
  }

  function handleSearchError(err) {
    const errorCode = err && err.code === 'ETIMEDOUT' ? 'search_timeout' : 'search_failed';
    const detail = extractSafeDiagnosticDetail(err);
    console.error(`candidate-duplicates: ${errorCode}${detail} on query ${queryCount + 1}`);
    if (queryCount > 0) {
      return {
        status: 'partial',
        query_count: queryCount,
        candidates: rankCandidates([...byNumber.values()], issue, extracted.terms, bodyEntries),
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

  for (const {index, query} of primaryQueries) {
    try {
      runAndIngest(index, query);
    } catch (err) {
      return handleSearchError(err);
    }
  }

  let ranked = rankCandidates([...byNumber.values()], issue, extracted.terms, bodyEntries);
  if (ranked.length < FALLBACK_THRESHOLD) {
    const fallbackSpec = buildFallbackSpec(
      repo,
      extracted,
      bodyEntries,
      primaryQueries.map(entry => entry.query)
    );
    if (fallbackSpec) {
      try {
        runAndIngest(2, fallbackSpec.query);
      } catch (err) {
        return handleSearchError(err);
      }
      const anchors = [fallbackSpec.lead, fallbackSpec.pivot].filter(Boolean);
      ranked = rankCandidates([...byNumber.values()], issue, extracted.terms, bodyEntries, anchors);
    }
  }

  return {
    status: 'ok',
    query_count: queryCount,
    candidates: ranked
  };
}

function findAndWriteCandidateDuplicates({issue, repo, outputPath, searchFn}) {
  const result = findCandidateDuplicates(issue, repo, searchFn);
  fs.writeFileSync(outputPath, JSON.stringify(result, null, 2) + '\n');
  return result;
}

module.exports = {
  buildFallbackQuery,
  buildSearchQueries,
  extractBodyTerms,
  extractTitleTerms,
  findAndWriteCandidateDuplicates,
  findCandidateDuplicates,
  sanitizeText
};
