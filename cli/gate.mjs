/*
 * Mochi CLI — JSON report + CI gate (continuous-integration gate).
 *
 * Pure, no browser, no files: it turns an assembled scan `spec` (from
 * assembleSpec) or a crawl `site` (from buildCrawlKit) into a compact,
 * machine-readable report, and judges that report against threshold options so
 * `mochi` can exit non-zero when a design/accessibility bar isn't met — the
 * thing a CI pipeline needs to fail a build on a regression.
 *
 * Exit-code convention used by the CLI: 0 = ok, 1 = usage/runtime error,
 * 2 = a gate threshold was not met.
 */

// Letter grades worst → best, so a higher index is a better grade.
const GRADES = ['F', 'D', 'C', 'B', 'A'];
export function gradeRank(g) { return GRADES.indexOf(String(g || '').toUpperCase().charAt(0)); }

/** One page's scan spec → a compact report object. */
export function scanReport(spec) {
  const a = spec.audit || {};
  const con = spec.a11y && spec.a11y.contrast;
  return {
    tool: 'mochi-cli',
    url: spec.source.url,
    designSystem: spec.designSystem.primary || null,
    grade: a.grade || null,
    score: a.overall ?? null,
    consistency: a.consistency ? a.consistency.score : null,
    accessibility: a.accessibility ? a.accessibility.score : null,
    contrast: con ? { checked: con.checked, failAA: con.failAA, worst: con.worst ? con.worst.ratio : null } : null,
    components: (spec.components || []).length,
    colorRoles: (spec.tokens.colors.roles || []).length,
    screenshots: spec.screenshots || [],
  };
}

/** A whole-site crawl `site` → a compact report object (contrast summed over pages). */
export function crawlReport(site) {
  const a = site.audit || {};
  let checked = 0, failAA = 0, withContrast = 0;
  const pageList = (site.pages || []).map(p => {
    const c = p.a11y && p.a11y.contrast;
    if (c) { checked += c.checked; failAA += c.failAA; withContrast++; }
    return {
      url: p.url, slug: p.slug,
      lang: p.a11y ? (p.a11y.lang || null) : null,
      contrastFailAA: c ? c.failAA : null,
      missingAlt: p.a11y ? p.a11y.images.missingAlt : null,
      unnamedControls: p.a11y ? p.a11y.controls.unnamed : null,
    };
  });
  return {
    tool: 'mochi-cli-crawl',
    host: site.host,
    pages: (site.pages || []).length,
    found: site.plan ? site.plan.found : null,
    designSystem: site.designSystem.primary || null,
    grade: a.grade || null,
    score: a.overall ?? null,
    consistency: a.consistency ? a.consistency.score : null,
    contrast: withContrast ? { checked, failAA } : null,
    components: (site.components || []).length,
    colorRoles: (site.tokens.colors.roles || []).length,
    pageList,
  };
}

/**
 * Judge a report against gate options. Returns { ok, code, reasons }.
 *   opts.minGrade         — fail if the overall grade is below this letter (A–F)
 *   opts.maxContrastFails — fail if AA contrast failures exceed this count
 * A threshold is simply skipped when the report has nothing to judge it on.
 */
export function evaluateGate(report, opts = {}) {
  const reasons = [];
  if (opts.minGrade) {
    const want = gradeRank(opts.minGrade), got = gradeRank(report.grade);
    if (want < 0) reasons.push(`--min-grade ${opts.minGrade} is not a grade A–F`);
    else if (report.grade && got >= 0 && got < want) {
      reasons.push(`grade ${report.grade} is below --min-grade ${String(opts.minGrade).toUpperCase().charAt(0)}`);
    }
  }
  if (opts.maxContrastFails != null && Number.isFinite(opts.maxContrastFails) && report.contrast) {
    if (report.contrast.failAA > opts.maxContrastFails) {
      reasons.push(`${report.contrast.failAA} WCAG-AA contrast failure(s) exceed --max-contrast-fails ${opts.maxContrastFails}`);
    }
  }
  return { ok: reasons.length === 0, code: reasons.length ? 2 : 0, reasons };
}
