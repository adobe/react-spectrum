/*
 * Copyright 2026 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {
  AgentDocsError,
  API_VERSION,
  ColorRole,
  CommonQueryOptions,
  EXIT_CODES,
  S2StyleMacroVisualTokens,
  TokenMatchCandidate,
  TokenMatchResult,
  VisualColorTokenEntry,
  VisualScaleEntry
} from '../types.js';
import {collectEnvelopeSnapshots, loadQueryContext, warningsForPackages} from './shared.js';
import {readSliceS2Assets} from '../cache.js';

export type RgbaTuple = [number, number, number, number];

export interface MatchTokensOptions extends CommonQueryOptions {
  match?: string;
  matchLight?: string;
  matchDark?: string;
  propertyFilter?: string;
  mode?: 'light' | 'dark';
  limit?: number;
}

const COLOR_ROLES: ColorRole[] = [
  'backgroundColor',
  'color',
  'borderColor',
  'outlineColor',
  'fill',
  'stroke'
];

const PROPERTY_ROLE_ALIASES: Record<string, ColorRole> = {
  backgroundcolor: 'backgroundColor',
  background: 'backgroundColor',
  bg: 'backgroundColor',
  color: 'color',
  text: 'color',
  textcolor: 'color',
  bordercolor: 'borderColor',
  border: 'borderColor',
  outlinecolor: 'outlineColor',
  outline: 'outlineColor',
  fill: 'fill',
  stroke: 'stroke'
};

const FONT_WEIGHT_WORDS: Record<string, number> = {
  normal: 400,
  regular: 400,
  medium: 500,
  semibold: 600,
  bold: 700,
  'extra-bold': 800,
  extrabold: 800,
  black: 900,
  heavy: 900
};

export function parseColorString(input: string): RgbaTuple | null {
  const s = input.trim().toLowerCase();
  if (!s) {
    return null;
  }
  if (s === 'white') {
    return [255, 255, 255, 1];
  }
  if (s === 'black') {
    return [0, 0, 0, 1];
  }
  if (s === 'transparent') {
    return [0, 0, 0, 0];
  }

  const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
  if (hexMatch) {
    const hex = hexMatch[1];
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
      return [r, g, b, Number(a.toFixed(3))];
    }
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
    return [r, g, b, Number(a.toFixed(3))];
  }

  // rgb(r, g, b[, a]) or rgb(r g b [/ a])
  const rgbMatch =
    /^rgba?\(\s*((?:\d+\.?\d*|\.\d+)%?)\s*[,\s]\s*((?:\d+\.?\d*|\.\d+)%?)\s*[,\s]\s*((?:\d+\.?\d*|\.\d+)%?)(?:\s*[,/]\s*((?:\d+\.?\d*|\.\d+)%?))?\s*\)$/.exec(
      s
    );
  if (rgbMatch) {
    const parseChannel = (val: string) =>
      val.endsWith('%') ? Math.round((parseFloat(val) / 100) * 255) : Math.round(parseFloat(val));
    const parseAlpha = (val?: string) => {
      if (!val) {
        return 1;
      }
      return val.endsWith('%') ? parseFloat(val) / 100 : parseFloat(val);
    };
    const r = parseChannel(rgbMatch[1]);
    const g = parseChannel(rgbMatch[2]);
    const b = parseChannel(rgbMatch[3]);
    const a = parseAlpha(rgbMatch[4]);
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b) || !Number.isFinite(a)) {
      return null;
    }
    return [
      Math.max(0, Math.min(255, r)),
      Math.max(0, Math.min(255, g)),
      Math.max(0, Math.min(255, b)),
      Math.max(0, Math.min(1, Number(a.toFixed(3))))
    ];
  }

  // hsl(h, s%, l%[, a]) or hsl(h s% l% [/ a])
  const hslMatch =
    /^hsla?\(\s*(-?(?:\d+\.?\d*|\.\d+))(?:deg)?\s*[,\s]\s*((?:\d+\.?\d*|\.\d+))%\s*[,\s]\s*((?:\d+\.?\d*|\.\d+))%(?:\s*[,/]\s*((?:\d+\.?\d*|\.\d+)%?))?\s*\)$/.exec(
      s
    );
  if (hslMatch) {
    const rawH = parseFloat(hslMatch[1]);
    const rawSat = parseFloat(hslMatch[2]);
    const rawL = parseFloat(hslMatch[3]);
    const a = hslMatch[4]
      ? hslMatch[4].endsWith('%')
        ? parseFloat(hslMatch[4]) / 100
        : parseFloat(hslMatch[4])
      : 1;
    if (
      !Number.isFinite(rawH) ||
      !Number.isFinite(rawSat) ||
      !Number.isFinite(rawL) ||
      !Number.isFinite(a)
    ) {
      return null;
    }
    const h = (((rawH % 360) + 360) % 360) / 360;
    const sat = Math.max(0, Math.min(100, rawSat)) / 100;
    const l = Math.max(0, Math.min(100, rawL)) / 100;
    const hue2rgb = (p: number, q: number, t: number) => {
      let tt = t;
      if (tt < 0) tt += 1;
      if (tt > 1) tt -= 1;
      if (tt < 1 / 6) return p + (q - p) * 6 * tt;
      if (tt < 1 / 2) return q;
      if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
      return p;
    };
    let r: number;
    let g: number;
    let b: number;
    if (sat === 0) {
      r = g = b = l;
    } else {
      const q = l < 0.5 ? l * (1 + sat) : l + sat - l * sat;
      const p = 2 * l - q;
      r = hue2rgb(p, q, h + 1 / 3);
      g = hue2rgb(p, q, h);
      b = hue2rgb(p, q, h - 1 / 3);
    }
    return [
      Math.round(r * 255),
      Math.round(g * 255),
      Math.round(b * 255),
      Math.max(0, Math.min(1, Number(a.toFixed(3))))
    ];
  }

  return null;
}

export function rgbaToHex(rgba: RgbaTuple): string {
  const [r, g, b, a] = rgba;
  const hex =
    '#' +
    [r, g, b]
      .map(v =>
        Math.max(0, Math.min(255, Math.round(v)))
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
      .toUpperCase();
  if (a < 0.999) {
    const alphaHex = Math.round(Math.max(0, Math.min(1, a)) * 255)
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
    return `${hex}${alphaHex}`;
  }
  return hex;
}

function srgbToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/**
 * Converts an RGBA tuple (0..255, alpha 0..1) into Björn Ottosson's OKLab (L, a, b).
 */
export function rgbaToOklab(rgba: RgbaTuple): [number, number, number] {
  const r = srgbToLinear(rgba[0]);
  const g = srgbToLinear(rgba[1]);
  const b = srgbToLinear(rgba[2]);

  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ];
}

/**
 * Perceptual OKLab distance scaled by 100 (0.0 = exact match, ~1-2 = barely noticeable).
 */
export function oklabDeltaE(a: RgbaTuple, b: RgbaTuple): number {
  if (a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && Math.abs(a[3] - b[3]) < 0.002) {
    return 0;
  }
  const [L1, a1, b1] = rgbaToOklab(a);
  const [L2, a2, b2] = rgbaToOklab(b);
  const dL = L1 - L2;
  const da = a1 - a2;
  const db = b1 - b2;
  const dAlpha = a[3] - b[3];
  const dist = Math.sqrt(dL * dL + da * da + db * db + dAlpha * dAlpha) * 100;
  return Math.round(dist * 10) / 10;
}

function parseLengthToPx(input: string): number | null {
  const s = input.trim().toLowerCase();
  const pxMatch = /^(-?(?:\d+\.?\d*|\.\d+))\s*px$/.exec(s);
  if (pxMatch) {
    const val = Number(pxMatch[1]);
    return Number.isFinite(val) ? val : null;
  }
  const remMatch = /^(-?(?:\d+\.?\d*|\.\d+))\s*rem$/.exec(s);
  if (remMatch) {
    const val = Number(remMatch[1]);
    return Number.isFinite(val) ? Math.round(val * 16 * 1000) / 1000 : null;
  }
  const bareMatch = /^(-?(?:\d+\.?\d*|\.\d+))$/.exec(s);
  if (bareMatch) {
    const val = Number(bareMatch[1]);
    return Number.isFinite(val) ? val : null;
  }
  return null;
}

interface ParsedFontQuery {
  fontSizePx?: number;
  fontWeight?: number;
  roleHint?: string;
}

function parseFontQuery(input: string): ParsedFontQuery | null {
  const s = input.trim().toLowerCase();
  if (!s) {
    return null;
  }
  let fontSizePx: number | undefined;
  let fontWeight: number | undefined;
  let roleHint: string | undefined;

  // Match "14px/700", "14/700", "16px bold", "20px", "700", "heading 20px"
  const slashMatch = /^((?:\d+\.?\d*|\.\d+))\s*(px|rem)?\s*\/\s*([a-z0-9-]+)$/.exec(s);
  if (slashMatch) {
    const val = Number(slashMatch[1]);
    if (!Number.isFinite(val)) {
      return null;
    }
    fontSizePx = slashMatch[2] === 'rem' ? Math.round(val * 16) : val;
    const rhs = slashMatch[3];
    if (FONT_WEIGHT_WORDS[rhs]) {
      fontWeight = FONT_WEIGHT_WORDS[rhs];
    } else if (/^\d{3}$/.test(rhs)) {
      fontWeight = Number(rhs);
    }
    return {fontSizePx, fontWeight};
  }

  const parts = s.split(/[\s,]+/).filter(Boolean);
  for (const part of parts) {
    if (part.endsWith('px') || part.endsWith('rem')) {
      const px = parseLengthToPx(part);
      if (px !== null) {
        fontSizePx = px;
        continue;
      }
    }
    if (FONT_WEIGHT_WORDS[part]) {
      fontWeight = FONT_WEIGHT_WORDS[part];
      continue;
    }
    if (/^\d{3}$/.test(part) && Number(part) >= 100 && Number(part) <= 900) {
      fontWeight = Number(part);
      continue;
    }
    if (/^\d+$/.test(part) && fontSizePx === undefined) {
      fontSizePx = Number(part);
      continue;
    }
    if (['ui', 'heading', 'title', 'body', 'detail', 'code'].includes(part)) {
      roleHint = part;
    }
  }

  if (fontSizePx === undefined && fontWeight === undefined && roleHint === undefined) {
    return null;
  }
  return {fontSizePx, fontWeight, roleHint};
}

function classifyPropertyKind(
  propertyFilter?: string | null
):
  | {kind: 'color'; role: ColorRole}
  | {kind: 'borderRadius' | 'borderWidth' | 'spacing' | 'padding' | 'font' | 'shadow'; prop: string}
  | null {
  if (!propertyFilter) {
    return null;
  }
  const lower = propertyFilter.trim().toLowerCase();
  if (PROPERTY_ROLE_ALIASES[lower]) {
    return {kind: 'color', role: PROPERTY_ROLE_ALIASES[lower]};
  }
  if (lower.includes('radius') || lower === 'rounded' || lower === 'cornerradius') {
    return {kind: 'borderRadius', prop: propertyFilter};
  }
  if (
    lower === 'borderwidth' ||
    lower === 'outlinewidth' ||
    (lower.startsWith('border') && lower.endsWith('width'))
  ) {
    return {kind: 'borderWidth', prop: propertyFilter};
  }
  if (
    lower.startsWith('padding') ||
    lower.startsWith('inset') ||
    ['top', 'bottom', 'left', 'right'].includes(lower)
  ) {
    return {kind: 'padding', prop: propertyFilter};
  }
  if (
    lower === 'spacing' ||
    lower.includes('gap') ||
    lower.startsWith('margin') ||
    lower.startsWith('scrollpadding') ||
    lower.startsWith('scrollmargin') ||
    lower === 'borderspacing'
  ) {
    return {kind: 'spacing', prop: propertyFilter};
  }
  if (lower === 'font' || lower === 'fontsize' || lower === 'typography') {
    return {kind: 'font', prop: propertyFilter};
  }
  if (lower === 'boxshadow' || lower === 'shadow' || lower === 'filter') {
    return {kind: 'shadow', prop: propertyFilter};
  }
  return null;
}

function matchColors(
  visualTokens: S2StyleMacroVisualTokens,
  options: {
    lightTarget?: RgbaTuple;
    darkTarget?: RgbaTuple;
    role?: ColorRole;
    mode: 'light' | 'dark';
    limit: number;
  }
): {semanticMatches: TokenMatchCandidate[]; paletteMatches: TokenMatchCandidate[]} {
  const {lightTarget, darkTarget, role, mode, limit} = options;
  const isPair = Boolean(lightTarget && darkTarget);

  const scoreEntry = (entry: VisualColorTokenEntry): number => {
    if (lightTarget && darkTarget) {
      const dL = oklabDeltaE(lightTarget, entry.light);
      const dD = oklabDeltaE(darkTarget, entry.dark);
      return Math.round(Math.hypot(dL, dD) * 10) / 10;
    }
    if (lightTarget) {
      return oklabDeltaE(lightTarget, entry.light);
    }
    if (darkTarget) {
      return oklabDeltaE(darkTarget, entry.dark);
    }
    return mode === 'dark'
      ? oklabDeltaE([0, 0, 0, 1], entry.dark)
      : oklabDeltaE([0, 0, 0, 1], entry.light);
  };

  const toCandidate = (entry: VisualColorTokenEntry, propName: string): TokenMatchCandidate => {
    const deltaE = scoreEntry(entry);
    return {
      token: entry.token,
      semantic: entry.semantic,
      property: propName,
      deltaE,
      exact: deltaE === 0,
      lightHex: rgbaToHex(entry.light),
      darkHex: rgbaToHex(entry.dark),
      ...(entry.forcedColors ? {forcedColors: entry.forcedColors} : {})
    };
  };

  const sortCandidates = (a: TokenMatchCandidate, b: TokenMatchCandidate) =>
    (a.deltaE ?? 999) - (b.deltaE ?? 999) ||
    a.token.length - b.token.length ||
    a.token.localeCompare(b.token);

  // Semantic candidates from either the requested role or all roles
  const semanticCandidates: TokenMatchCandidate[] = [];
  const rolesToSearch = role ? [role] : COLOR_ROLES;
  const seenSemantic = new Set<string>();
  for (const r of rolesToSearch) {
    const list = visualTokens.semanticColors[r] || [];
    for (const entry of list) {
      const key = `${r}:${entry.token}`;
      if (!seenSemantic.has(key)) {
        seenSemantic.add(key);
        semanticCandidates.push(toCandidate(entry, r));
      }
    }
  }
  semanticCandidates.sort(sortCandidates);

  // Palette scale candidates
  const paletteCandidates = (visualTokens.baseColors || [])
    .map(entry => toCandidate(entry, role || 'color'))
    .sort(sortCandidates);

  // Keep close matches (or top N); if there are exact matches, prioritize them plus a few near neighbors
  const maxDelta = isPair ? 25 : 20;
  const filterAndSlice = (items: TokenMatchCandidate[]) => {
    const exact = items.filter(i => i.exact);
    if (exact.length >= limit) {
      return exact.slice(0, limit);
    }
    const withinThreshold = items.filter(i => (i.deltaE ?? 999) <= maxDelta);
    if (withinThreshold.length > 0) {
      return withinThreshold.slice(0, limit);
    }
    return items.slice(0, Math.min(limit, 5));
  };

  return {
    semanticMatches: filterAndSlice(semanticCandidates),
    paletteMatches: filterAndSlice(paletteCandidates)
  };
}

function matchScaleTokens(
  entries: VisualScaleEntry[],
  rawQuery: string,
  propertyName: string,
  limit: number
): TokenMatchCandidate[] {
  const lower = rawQuery.trim().toLowerCase();
  const targetPx = parseLengthToPx(rawQuery);
  const candidates: TokenMatchCandidate[] = [];

  for (const entry of entries) {
    if (lower === '100%' && entry.cssValue === '100%') {
      candidates.push({
        token: entry.token,
        semantic: true,
        property: propertyName,
        deltaPx: 0,
        exact: true,
        cssValue: entry.cssValue
      });
      continue;
    }
    if (targetPx !== null && entry.px !== undefined) {
      const deltaPx = Math.round(Math.abs(entry.px - targetPx) * 1000) / 1000;
      candidates.push({
        token: entry.token,
        semantic: true,
        property: propertyName,
        deltaPx,
        exact: deltaPx === 0,
        cssValue: entry.cssValue,
        details: `${entry.px}px (${entry.cssValue})`
      });
    } else if (
      entry.cssValue.toLowerCase().includes(lower) ||
      entry.token.toLowerCase().includes(lower)
    ) {
      candidates.push({
        token: entry.token,
        semantic: true,
        property: propertyName,
        exact: entry.cssValue.toLowerCase() === lower || entry.token.toLowerCase() === lower,
        cssValue: entry.cssValue
      });
    }
  }

  candidates.sort(
    (a, b) =>
      (a.deltaPx ?? 9999) - (b.deltaPx ?? 9999) ||
      Number(b.exact) - Number(a.exact) ||
      a.token.localeCompare(b.token)
  );

  return candidates.slice(0, limit);
}

function matchTypographyTokens(
  visualTokens: S2StyleMacroVisualTokens,
  parsed: ParsedFontQuery,
  limit: number
): TokenMatchCandidate[] {
  const scored = (visualTokens.typography || []).map(entry => {
    const sizeDiff =
      parsed.fontSizePx !== undefined ? Math.abs(entry.fontSizePx - parsed.fontSizePx) : 0;
    const weightDiff =
      parsed.fontWeight !== undefined ? Math.abs(entry.fontWeight - parsed.fontWeight) / 100 : 0;
    const rolePenalty = parsed.roleHint && entry.role !== parsed.roleHint ? 3 : 0;
    const score = sizeDiff * 2 + weightDiff + rolePenalty;
    const exact =
      (parsed.fontSizePx === undefined || entry.fontSizePx === parsed.fontSizePx) &&
      (parsed.fontWeight === undefined || entry.fontWeight === parsed.fontWeight) &&
      (!parsed.roleHint || entry.role === parsed.roleHint);

    return {
      score,
      candidate: {
        token: entry.token,
        semantic: true,
        property: 'font',
        deltaPx: parsed.fontSizePx !== undefined ? sizeDiff : undefined,
        exact,
        details: `${entry.fontSizePx}px / weight ${entry.fontWeight} (${entry.fontWeightToken}) / lh ${entry.lineHeight} / ${entry.fontFamily} / color '${entry.color}'`
      } satisfies TokenMatchCandidate
    };
  });

  scored.sort(
    (a, b) =>
      a.score - b.score ||
      Number(b.candidate.exact) - Number(a.candidate.exact) ||
      a.candidate.token.localeCompare(b.candidate.token)
  );

  return scored.slice(0, limit).map(s => s.candidate);
}

function matchShadowTokens(
  visualTokens: S2StyleMacroVisualTokens,
  rawQuery: string,
  limit: number
): TokenMatchCandidate[] {
  const lower = rawQuery.trim().toLowerCase();
  const candidates: TokenMatchCandidate[] = (visualTokens.shadows || []).map(s => {
    const exact = s.token.toLowerCase() === lower || s.cssValue.toLowerCase() === lower;
    return {
      token: s.token,
      semantic: true,
      property: 'boxShadow',
      exact,
      cssValue: s.cssValue,
      details: s.cssValue
    };
  });
  const filtered = candidates.filter(
    c =>
      c.exact ||
      c.token.toLowerCase().includes(lower) ||
      (c.cssValue || '').toLowerCase().includes(lower)
  );
  return (filtered.length > 0 ? filtered : candidates).slice(0, limit);
}

export function formatTokenMatchMarkdown(result: Omit<TokenMatchResult, 'markdown'>): string {
  const lines: string[] = [];
  const {query, matchKind, semanticMatches, paletteMatches, provenance} = result;

  if (matchKind === 'color-pair') {
    const propLabel = query.property || 'all color roles';
    lines.push(
      `Matches for light ${query.matchLight} / dark ${query.matchDark} (${propLabel}) — ${provenance.packageName}@${provenance.packageVersion}:`
    );
  } else if (matchKind === 'color') {
    const propLabel = query.property || 'all color roles';
    const modeLabel = query.mode || 'light';
    const val = query.match || query.matchLight || query.matchDark || '';
    lines.push(
      `Matches for ${val} (${propLabel}, ${modeLabel}) — ${provenance.packageName}@${provenance.packageVersion}:`
    );
  } else {
    const propLabel = query.property || matchKind;
    lines.push(
      `Matches for ${query.match} (${propLabel}) — ${provenance.packageName}@${provenance.packageVersion}:`
    );
  }

  const formatColorRow = (c: TokenMatchCandidate, showProp: boolean) => {
    const name = showProp ? `${c.token} (${c.property})` : c.token;
    const dist = c.exact ? 'exact, ΔE 0.0' : `ΔE ${(c.deltaE ?? 0).toFixed(1)}`;
    const hcm = c.forcedColors ? `  forcedColors: ${c.forcedColors}` : '';
    return `  ${name.padEnd(22)} light ${c.lightHex}  dark ${c.darkHex}  (${dist})${hcm}`;
  };

  if (matchKind === 'color' || matchKind === 'color-pair') {
    const showProp = !query.property;
    lines.push('');
    lines.push('Semantic (prefer for UI intent):');
    if (semanticMatches.length === 0) {
      lines.push('  (no close semantic token matches)');
    } else {
      for (const c of semanticMatches) {
        lines.push(formatColorRow(c, showProp));
      }
    }

    lines.push('');
    lines.push('Palette scale (decorative / charts):');
    if (paletteMatches.length === 0) {
      lines.push('  (no close palette token matches)');
    } else {
      for (const c of paletteMatches) {
        lines.push(formatColorRow(c, false));
      }
    }
  } else {
    lines.push('');
    if (semanticMatches.length === 0) {
      lines.push('  (no matching tokens found)');
    } else {
      for (const c of semanticMatches) {
        const dist = c.exact ? 'exact' : c.deltaPx !== undefined ? `Δ ${c.deltaPx}px` : 'match';
        const info = c.details || c.cssValue || '';
        lines.push(`  ${c.token.padEnd(18)} ${info}  (${dist})`);
      }
    }

    // Helpful hint when spacing/padding value is off-grid
    if (
      (matchKind === 'spacing' || matchKind === 'padding') &&
      semanticMatches.length > 0 &&
      !semanticMatches[0].exact
    ) {
      lines.push('');
      lines.push(
        `Tip: Nearest Spectrum token is \`${semanticMatches[0].token}\` (${semanticMatches[0].details || semanticMatches[0].cssValue}). If an exact off-grid value is strictly required, use \`space(...)\` / \`size(...)\` or an arbitrary value \`'[...]'\`.`
      );
    }
  }

  return lines.join('\n');
}

export async function matchTokens(options: MatchTokensOptions): Promise<TokenMatchResult> {
  const {match, matchLight, matchDark, propertyFilter} = options;
  const mode: 'light' | 'dark' = options.mode === 'dark' ? 'dark' : 'light';
  const limit = Math.max(1, Math.min(options.limit ?? 8, 25));

  if (!match && !matchLight && !matchDark) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      'Provide --match <value> or --match-light <color> / --match-dark <color>.',
      EXIT_CODES.INVALID_ARGS
    );
  }

  if (match && (matchLight || matchDark)) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      'Do not combine --match with --match-light / --match-dark.',
      EXIT_CODES.INVALID_ARGS
    );
  }

  const {index, resolution, getSliceDir} = await loadQueryContext(options, {defaultLibrary: 's2'});
  const s2Prov = resolution.packages['@react-spectrum/s2'];
  if (!s2Prov) {
    throw new AgentDocsError(
      'ERR_SNAPSHOT_NOT_FOUND',
      `'@react-spectrum/s2' is not installed in '${resolution.cwd}'. Pass --version @react-spectrum/s2@latest to match S2 tokens outside an S2 project.`,
      EXIT_CODES.NOT_FOUND
    );
  }

  const sliceDir = await getSliceDir(s2Prov);
  const assets = readSliceS2Assets(sliceDir);
  const visualTokens = assets?.styleMacro?.visualTokens;
  if (!visualTokens) {
    throw new AgentDocsError(
      'ERR_SNAPSHOT_NOT_FOUND',
      `Visual token metadata is not available in snapshot '${s2Prov.snapshotId}'. Run 'spectrum prefetch' or use a newer snapshot.`,
      EXIT_CODES.NOT_FOUND
    );
  }

  const propClassification = classifyPropertyKind(propertyFilter);
  if (propertyFilter && !propClassification) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      `Unsupported --property '${propertyFilter}' for token matching. Supported properties: backgroundColor, color, borderColor, outlineColor, fill, stroke, borderRadius, borderWidth, padding, margin, gap, inset, font, boxShadow.`,
      EXIT_CODES.INVALID_ARGS
    );
  }
  let matchKind: TokenMatchResult['matchKind'];
  let semanticMatches: TokenMatchCandidate[] = [];
  let paletteMatches: TokenMatchCandidate[] = [];

  if (matchLight || matchDark) {
    const lightRgba = matchLight ? parseColorString(matchLight) : undefined;
    const darkRgba = matchDark ? parseColorString(matchDark) : undefined;
    if (matchLight && !lightRgba) {
      throw new AgentDocsError(
        'ERR_INVALID_ARGS',
        `Could not parse --match-light color '${matchLight}'. Use hex (#RRGGBB), rgb(...), or hsl(...).`,
        EXIT_CODES.INVALID_ARGS
      );
    }
    if (matchDark && !darkRgba) {
      throw new AgentDocsError(
        'ERR_INVALID_ARGS',
        `Could not parse --match-dark color '${matchDark}'. Use hex (#RRGGBB), rgb(...), or hsl(...).`,
        EXIT_CODES.INVALID_ARGS
      );
    }
    if (propClassification && propClassification.kind !== 'color') {
      throw new AgentDocsError(
        'ERR_INVALID_ARGS',
        `--match-light/--match-dark only applies to color properties (got --property '${propertyFilter}').`,
        EXIT_CODES.INVALID_ARGS
      );
    }
    matchKind = lightRgba && darkRgba ? 'color-pair' : 'color';
    const matched = matchColors(visualTokens, {
      lightTarget: lightRgba || undefined,
      darkTarget: darkRgba || undefined,
      role: propClassification?.kind === 'color' ? propClassification.role : undefined,
      mode: darkRgba && !lightRgba ? 'dark' : 'light',
      limit
    });
    semanticMatches = matched.semanticMatches;
    paletteMatches = matched.paletteMatches;
  } else {
    const raw = match!;
    const parsedColor = parseColorString(raw);

    if (propClassification?.kind === 'color' || (!propClassification && parsedColor)) {
      if (!parsedColor) {
        throw new AgentDocsError(
          'ERR_INVALID_ARGS',
          `Could not parse color '${raw}' for property '${propertyFilter}'. Use hex (#RRGGBB), rgb(...), or hsl(...).`,
          EXIT_CODES.INVALID_ARGS
        );
      }
      matchKind = 'color';
      const matched = matchColors(visualTokens, {
        lightTarget: mode === 'light' ? parsedColor : undefined,
        darkTarget: mode === 'dark' ? parsedColor : undefined,
        role: propClassification?.kind === 'color' ? propClassification.role : undefined,
        mode,
        limit
      });
      semanticMatches = matched.semanticMatches;
      paletteMatches = matched.paletteMatches;
    } else if (propClassification?.kind === 'borderRadius') {
      matchKind = 'borderRadius';
      semanticMatches = matchScaleTokens(visualTokens.borderRadius, raw, 'borderRadius', limit);
    } else if (propClassification?.kind === 'borderWidth') {
      matchKind = 'borderWidth';
      semanticMatches = matchScaleTokens(visualTokens.borderWidth, raw, 'borderWidth', limit);
    } else if (propClassification?.kind === 'padding') {
      matchKind = 'padding';
      semanticMatches = matchScaleTokens(visualTokens.padding, raw, propClassification.prop, limit);
    } else if (propClassification?.kind === 'spacing') {
      matchKind = 'spacing';
      semanticMatches = matchScaleTokens(visualTokens.spacing, raw, propClassification.prop, limit);
    } else if (propClassification?.kind === 'font') {
      const parsedFont = parseFontQuery(raw);
      if (!parsedFont) {
        throw new AgentDocsError(
          'ERR_INVALID_ARGS',
          `Could not parse font query '${raw}'. Examples: '14px/700', '20px', '16px bold'.`,
          EXIT_CODES.INVALID_ARGS
        );
      }
      matchKind = 'font';
      semanticMatches = matchTypographyTokens(visualTokens, parsedFont, limit);
    } else if (propClassification?.kind === 'shadow') {
      matchKind = 'shadow';
      semanticMatches = matchShadowTokens(visualTokens, raw, limit);
    } else {
      // Auto-detect when --property is omitted
      const isFontSlash = /^(?:\d+\.?\d*|\.\d+)\s*(px|rem)?\s*\/\s*[a-z0-9-]+$/i.test(raw.trim());
      if (isFontSlash) {
        const parsedFont = parseFontQuery(raw)!;
        matchKind = 'font';
        semanticMatches = matchTypographyTokens(visualTokens, parsedFont, limit);
      } else if (parseLengthToPx(raw) !== null) {
        matchKind = 'spacing';
        semanticMatches = matchScaleTokens(visualTokens.spacing, raw, 'spacing', limit);
      } else {
        throw new AgentDocsError(
          'ERR_INVALID_ARGS',
          `Could not infer visual type for '--match ${raw}'. Pass a color (#3B63FB, rgb(...)), a length (16px, 0.5rem), a font spec (14px/700), or specify --property (backgroundColor, color, borderRadius, borderWidth, padding, spacing, font, boxShadow).`,
          EXIT_CODES.INVALID_ARGS
        );
      }
    }
  }

  const baseResult: Omit<TokenMatchResult, 'markdown'> = {
    apiVersion: API_VERSION,
    matchKind,
    query: {
      ...(match ? {match} : {}),
      ...(matchLight ? {matchLight} : {}),
      ...(matchDark ? {matchDark} : {}),
      property: propertyFilter || null,
      ...(matchKind === 'color' ? {mode: matchDark && !matchLight ? 'dark' : mode} : {})
    },
    provenance: {
      packageName: s2Prov.packageName,
      packageVersion: s2Prov.packageVersion,
      snapshotId: s2Prov.snapshotId,
      exactMatch: s2Prov.exactMatch
    },
    snapshots: collectEnvelopeSnapshots(index, [s2Prov.snapshotId]),
    resolution,
    warnings: warningsForPackages(resolution, [s2Prov.packageName]),
    semanticMatches,
    paletteMatches
  };

  return {
    ...baseResult,
    markdown: formatTokenMatchMarkdown(baseResult)
  };
}
