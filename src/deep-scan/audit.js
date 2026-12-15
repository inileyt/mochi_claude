/*
 * Mochi — Deep Scan: Design audit. The scan already measures the page's tokens
 * (colours, type scale, spacing, radii, shadows) and its accessibility; this
 * reads that back and judges it — how consistent the design system is and how
 * accessible the page is — into a grade with concrete, ranked findings.
 *
 * It adds no capture and no permission: it is pure arithmetic over scan.spec
 * (tokens + a11y), written to scan.spec.audit and emitted as AUDIT.md. So an AI
 * rebuilding the page gets not just "here is the design" but "here is what to
 * tighten": fold these near-identical colours, this spacing is off the grid,
 * these controls have no name.
 *
 *   Mochi.deepAudit.buildAudit(spec) / .auditMd(audit, spec)   (pure, Node-testable)
 */
(() => {
  const Mochi = (globalThis.Mochi = globalThis.Mochi || {});
  const D = Mochi.deepScan;

  // ——— tiny self-contained colour parsing (so the pure functions test in Node, no Mochi.color) ———
  function rgbOf(hex) {
    if (typeof hex !== 'string') return null;
    const m = hex.trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})\b/i);
    if (!m) return null;
    let h = m[1];
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
  }
  // Perceptual-ish distance (redmean) — 0 identical, ~765 opposite. Two colours under ~16 read as "the same".
  function colorDist(a, b) {
    const x = rgbOf(a), y = rgbOf(b);
    if (!x || !y) return Infinity;
    const rm = (x.r + y.r) / 2, dr = x.r - y.r, dg = x.g - y.g, db = x.b - y.b;
    return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db);
  }
  const NEAR = 16;

  /** Group a list of hexes so colours within NEAR of an earlier one fold into it. Returns {distinct, groups:[[hex,...]]}. */
  function clusterColors(hexes) {
    const groups = [];
    for (const hex of hexes) {
      if (!rgbOf(hex)) continue;
      const g = groups.find(grp => colorDist(grp[0], hex) <= NEAR);
      if (g) { if (!g.includes(hex)) g.push(hex); } else groups.push([hex]);
    }
    return { distinct: groups.length, groups };
  }
  const baseHex = v => (typeof v === 'string' ? v.split('/')[0].trim() : ''); // "#aabbcc / 50%" → "#aabbcc"
  const uniq = arr => [...new Set(arr)];
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const letter = s => (s >= 90 ? 'A' : s >= 80 ? 'B' : s >= 70 ? 'C' : s >= 60 ? 'D' : 'F');

  // ——— consistency: is this a tight design system or a sprawl? ———
  function auditConsistency(tokens) {
    const t = tokens || {};
    const findings = [];
    let score = 100;

    // Colours: count palette after folding near-identical ones.
    const bgHex = (t.colors?.backgrounds || []).map(x => baseHex(x.value)).filter(Boolean);
    const txtHex = (t.colors?.text || []).map(x => baseHex(x.value)).filter(Boolean);
    const palette = uniq([...bgHex, ...txtHex]);
    const cluster = clusterColors(palette);
    const redundant = palette.length - cluster.distinct;
    const colors = { declared: palette.length, distinct: cluster.distinct, redundant, nearDuplicates: cluster.groups.filter(g => g.length > 1) };
    if (redundant > 0) {
      const pen = Math.min(15, redundant * 3); score -= pen;
      findings.push({ area: 'colours', severity: redundant >= 3 ? 'warn' : 'nit', text: `${palette.length} colours in the palette could fold to ${cluster.distinct} — ${redundant} are near-duplicates (e.g. ${cluster.groups.filter(g => g.length > 1).slice(0, 2).map(g => g.join(' ≈ ')).join('; ')}).` });
    }

    // Type scale: how many distinct font sizes.
    const sizes = uniq((t.typography?.scale || []).map(s => parseFloat(s.size)).filter(n => Number.isFinite(n)));
    const type = { steps: sizes.length, sizes: sizes.sort((a, b) => b - a) };
    if (sizes.length > 8) { const pen = Math.min(15, (sizes.length - 8) * 2); score -= pen; findings.push({ area: 'type', severity: 'warn', text: `${sizes.length} distinct font sizes — a type scale usually needs 5–8. Consider collapsing to a ratio scale.` }); }

    // Spacing: values off the detected base grid.
    const base = t.spacing?.base || null;
    const spaceScale = (t.spacing?.scale || []).filter(n => Number.isFinite(n));
    const offGrid = base ? spaceScale.filter(v => v % base !== 0) : [];
    const spacing = { base, values: spaceScale.length, offGrid };
    if (base && offGrid.length) { const pen = Math.min(12, offGrid.length * 2); score -= pen; findings.push({ area: 'spacing', severity: offGrid.length >= 3 ? 'warn' : 'nit', text: `Spacing base looks like ${base}px, but ${offGrid.length} value${offGrid.length === 1 ? '' : 's'} are off the grid: ${offGrid.join(', ')}px.` }); }
    else if (!base && spaceScale.length) { score -= 6; findings.push({ area: 'spacing', severity: 'nit', text: `No consistent spacing base (no 4/5/6/8px grid behind the ${spaceScale.length} values) — a grid makes layouts easier to reproduce.` }); }

    // Radii & shadows: sprawl.
    const radii = (t.radius || []).length, shadows = (t.shadows || []).length;
    if (radii > 4) { score -= Math.min(8, (radii - 4) * 2); findings.push({ area: 'radius', severity: 'nit', text: `${radii} distinct corner radii — most systems use 2–4.` }); }
    if (shadows > 5) { score -= Math.min(8, (shadows - 5) * 2); findings.push({ area: 'shadow', severity: 'nit', text: `${shadows} distinct box-shadows — an elevation scale of 3–5 is easier to keep consistent.` }); }

    score = clamp(Math.round(score), 0, 100);
    return { score, grade: letter(score), colors, type, spacing, radii, shadows, findings };
  }

  // ——— accessibility: grade the a11y the scan already measured ———
  function auditA11y(a11y) {
    if (!a11y) return null;
    const findings = (a11y.issues || []).map(text => ({ area: 'a11y', severity: /no |fail|skip/i.test(text) ? 'warn' : 'nit', text }));
    let score = 100;
    const img = a11y.images || {}, ctl = a11y.controls || {}, con = a11y.contrast || {}, head = a11y.headings || {}, lm = a11y.landmarks || {}, doc = a11y.document || {};
    if (img.missingAlt) score -= Math.min(20, img.missingAlt * 4);
    if (ctl.unnamed?.length) score -= Math.min(20, ctl.unnamed.length * 4);
    if (con.checked) score -= Math.min(30, Math.round((con.failAA / con.checked) * 60)); // proportion of text that fails AA
    if (head.h1Count === 0 || head.h1Count > 1) score -= 8;
    if (head.skippedLevel) score -= 5;
    if (lm.mainCount === 0 || lm.mainCount > 1) score -= 5;
    if (ctl.positiveTabindex?.length) score -= 5;
    if (!doc.lang) score -= 5;
    score = clamp(Math.round(score), 0, 100);
    return {
      score, grade: letter(score),
      contrastFails: con.failAA || 0, contrastChecked: con.checked || 0,
      missingAlt: img.missingAlt || 0, unnamedControls: ctl.unnamed?.length || 0,
      findings,
    };
  }

  /** The whole audit, from an already-collected spec. Defensive: tokens and/or a11y may be absent. */
  function buildAudit(spec) {
    const s = spec || {};
    const consistency = auditConsistency(s.tokens);
    const a11y = auditA11y(s.a11y);
    const parts = [consistency.score, ...(a11y ? [a11y.score] : [])];
    const overall = Math.round(parts.reduce((a, b) => a + b, 0) / parts.length);
    const order = { warn: 0, nit: 1 };
    const findings = [...consistency.findings, ...(a11y?.findings || [])].sort((a, b) => (order[a.severity] ?? 2) - (order[b.severity] ?? 2));
    return { overall, grade: letter(overall), consistency, accessibility: a11y, findings };
  }

  // ——— AUDIT.md ———
  function auditMd(audit, spec) {
    const a = audit || buildAudit(spec);
    const own = spec?.source?.ownSite;
    const c = a.consistency, ac = a.accessibility;
    const out = [`# Design audit`, ''];
    out.push(`**Overall: ${a.grade}** (${a.overall}/100) — design consistency ${c.grade} (${c.score}), accessibility ${ac ? `${ac.grade} (${ac.score})` : 'not measured'}.`, '');
    out.push('A read of the tokens and accessibility the scan measured — what is tight, and what to tighten in the rebuild. Scores are a guide, not a verdict.', '');

    out.push('## Design consistency', '');
    out.push(`- Palette: ${c.colors.declared} colour${c.colors.declared === 1 ? '' : 's'}, ${c.colors.distinct} distinct after folding near-identical ones${c.colors.redundant ? ` (**${c.colors.redundant} redundant**)` : ' — clean'}.`);
    for (const g of (c.colors.nearDuplicates || []).slice(0, 4)) out.push(`  - ${g.join(' ≈ ')}`);
    out.push(`- Type scale: ${c.type.steps} distinct size${c.type.steps === 1 ? '' : 's'}${c.type.sizes.length ? ` (${c.type.sizes.map(s => s + 'px').join(', ')})` : ''}.`);
    out.push(`- Spacing: ${c.spacing.base ? `base ${c.spacing.base}px` : 'no consistent base'}, ${c.spacing.values} value${c.spacing.values === 1 ? '' : 's'}${c.spacing.offGrid.length ? `, **off-grid: ${c.spacing.offGrid.join(', ')}px**` : c.spacing.base ? ' — all on the grid' : ''}.`);
    out.push(`- Radii: ${c.radii} · shadows: ${c.shadows}.`, '');

    if (ac) {
      out.push(`## Accessibility (${ac.grade})`, '');
      out.push(`- Contrast: ${ac.contrastFails} of ${ac.contrastChecked} text samples fail WCAG AA.`);
      out.push(`- Images missing \`alt\`: ${ac.missingAlt}. Controls with no accessible name: ${ac.unnamedControls}.`, '');
    }

    if (a.findings.length) {
      out.push('## What to tighten (ranked)', '');
      for (const f of a.findings) out.push(`- ${f.severity === 'warn' ? '⚠️' : '·'} **${f.area}** — ${f.text}`);
    } else out.push('## What to tighten', '', 'Nothing stood out — the tokens are consistent and the accessibility checks pass.');
    out.push('');
    if (!own) out.push('_Measured on placeholders of the real content; the numbers are structural (tokens, contrast, semantics), not about the specific copy or images._', '');
    return out.join('\n').replace(/\n{3,}/g, '\n\n');
  }

  Mochi.deepAudit = { buildAudit, auditMd, auditConsistency, auditA11y, clusterColors, colorDist };

  // Phase: pure, runs late (after tokens @40 and a11y @46 have populated the spec).
  D.addPhase({
    id: 'audit', order: 85, cdp: false, label: 'deep.step.audit', budget: 2000, weight: 1,
    async run(scan) {
      try { scan.spec.audit = buildAudit(scan.spec); } catch (err) { scan.spec.notes.push(`Design audit skipped: ${err.message}`); }
    },
  });

  // Writer: AUDIT.md (and spec.audit is already in spec.json via the phase). Recompute if the phase didn't run.
  D.writers = D.writers || [];
  D.writers.push(scan => {
    const t = scan.spec.tokens, a = scan.spec.a11y;
    if (!t && !a) return []; // nothing measured → no audit file
    const audit = scan.spec.audit || buildAudit(scan.spec);
    return [{ name: 'AUDIT.md', data: auditMd(audit, scan.spec) }];
  });

  if (typeof module !== 'undefined') module.exports = Mochi.deepAudit;
})();
