/*
 * Mochi CLI — `mochi diff A B`. Compare two scans (two URLs, or a page against
 * its redesign) and say what changed: design system, audit grade, colour roles,
 * fonts, spacing, components and the a11y headline.
 *
 * diffSpecs() is pure (two assembled specs → a structured diff) so the test can
 * drive it directly; diffText() renders it for the terminal.
 */

function colorMap(spec) { const m = {}; for (const r of spec.tokens.colors.roles || []) m[r.role] = r.hex; return m; }
function compSig(c) { return [c.type, c.variant, c.size].filter(Boolean).join('/'); }
function multiset(arr) { const m = new Map(); for (const x of arr) m.set(x, (m.get(x) || 0) + 1); return m; }

/** Two assembled specs (from assembleSpec, with .audit set) → a structured diff. */
export function diffSpecs(a, b) {
  const auA = a.audit || {}, auB = b.audit || {};
  const dsA = a.designSystem.primary || null, dsB = b.designSystem.primary || null;

  const colors = [];
  const ca = colorMap(a), cb = colorMap(b);
  for (const role of new Set([...Object.keys(ca), ...Object.keys(cb)])) {
    if (ca[role] !== cb[role]) colors.push({ role, a: ca[role] || null, b: cb[role] || null });
  }

  const famA = a.tokens.typography.families || [], famB = b.tokens.typography.families || [];

  const sa = multiset((a.components || []).map(compSig)), sb = multiset((b.components || []).map(compSig));
  const added = [], removed = [];
  for (const [sig, n] of sa) { for (let i = 0; i < n - (sb.get(sig) || 0); i++) removed.push(sig); }
  for (const [sig, n] of sb) { for (let i = 0; i < n - (sa.get(sig) || 0); i++) added.push(sig); }

  const aa = a.a11y || {}, ab = b.a11y || {};
  const conA = aa.contrast, conB = ab.contrast;

  return {
    a: a.source.url, b: b.source.url,
    designSystem: { a: dsA, b: dsB, changed: dsA !== dsB },
    grade: { a: auA.grade || null, b: auB.grade || null, scoreA: auA.overall ?? null, scoreB: auB.overall ?? null, delta: (auB.overall ?? 0) - (auA.overall ?? 0) },
    colors,
    typography: { added: famB.filter(f => !famA.includes(f)), removed: famA.filter(f => !famB.includes(f)) },
    spacing: { baseA: a.tokens.spacing.base ?? null, baseB: b.tokens.spacing.base ?? null, radiiA: (a.tokens.radius || []).length, radiiB: (b.tokens.radius || []).length },
    components: { added, removed },
    a11y: {
      langA: aa.lang || null, langB: ab.lang || null,
      h1A: aa.headings ? aa.headings.h1Count : null, h1B: ab.headings ? ab.headings.h1Count : null,
      missingAltA: aa.images ? aa.images.missingAlt : null, missingAltB: ab.images ? ab.images.missingAlt : null,
      contrastFailA: conA ? conA.failAA : null, contrastFailB: conB ? conB.failAA : null,
    },
  };
}

/** True when the diff found any difference worth printing. */
export function hasChanges(d) {
  return d.designSystem.changed || d.grade.delta !== 0 || d.colors.length > 0 ||
    d.typography.added.length > 0 || d.typography.removed.length > 0 ||
    d.components.added.length > 0 || d.components.removed.length > 0 ||
    d.spacing.baseA !== d.spacing.baseB;
}

const arrow = (x, y) => x === y ? `${x}` : `${x} → ${y}`;

/** Render the diff for the terminal. */
export function diffText(d) {
  const out = [`Mochi diff`, `  A: ${d.a}`, `  B: ${d.b}`, ''];

  const g = d.grade;
  const sign = g.delta > 0 ? `+${g.delta}` : `${g.delta}`;
  out.push(`Grade:        ${arrow(g.a, g.b)}${g.scoreA != null && g.scoreB != null ? `  (${g.scoreA} → ${g.scoreB}, ${sign})` : ''}`);
  out.push(`Design system: ${arrow(d.designSystem.a || 'none', d.designSystem.b || 'none')}`);

  if (d.colors.length) { out.push('', 'Colour roles:'); for (const c of d.colors) out.push(`  ${c.role.padEnd(11)} ${arrow(c.a || '—', c.b || '—')}`); }

  if (d.typography.added.length || d.typography.removed.length) {
    out.push('', 'Fonts:');
    for (const f of d.typography.removed) out.push(`  − ${f}`);
    for (const f of d.typography.added) out.push(`  + ${f}`);
  }

  if (d.spacing.baseA !== d.spacing.baseB) out.push('', `Spacing base: ${arrow((d.spacing.baseA ?? '—') + 'px', (d.spacing.baseB ?? '—') + 'px')}`);

  if (d.components.added.length || d.components.removed.length) {
    out.push('', 'Components:');
    for (const s of d.components.removed) out.push(`  − ${s}`);
    for (const s of d.components.added) out.push(`  + ${s}`);
  }

  const a = d.a11y;
  const a11yBits = [];
  if (a.contrastFailA !== a.contrastFailB) a11yBits.push(`contrast fails ${arrow(a.contrastFailA, a.contrastFailB)}`);
  if (a.missingAltA !== a.missingAltB) a11yBits.push(`images without alt ${arrow(a.missingAltA, a.missingAltB)}`);
  if (a.h1A !== a.h1B) a11yBits.push(`<h1> count ${arrow(a.h1A, a.h1B)}`);
  if (a.langA !== a.langB) a11yBits.push(`lang ${arrow(a.langA || '—', a.langB || '—')}`);
  if (a11yBits.length) { out.push('', 'Accessibility:'); for (const bit of a11yBits) out.push(`  ${bit}`); }

  if (!hasChanges(d)) out.push('', 'No meaningful differences — the two look like the same design.');
  return out.join('\n') + '\n';
}
