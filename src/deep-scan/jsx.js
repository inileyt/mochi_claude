/*
 * Mochi — Deep Scan output: React/JSX flavour of the component code. Phase 1
 * (code.js) writes plain CSS classes + an HTML preview; this writes the same
 * components as React function components, so a React codebase can paste them
 * straight in. It reuses the exact class names from code.js, so the output
 * pairs with the same components.css (import "./components.css").
 *
 * Idiomatic, not one-dumb-component-per-class: all buttons collapse into one
 * <Button variant size> whose className is the code.js class, inputs into
 * <Field>, and every other detected component is its own PascalCase component.
 *
 * Writes one file into the rebuild kit:
 *   components.jsx — the components + a <Preview> default export that renders
 *                    them, so it runs the moment it is dropped into a React app.
 *
 * Pure (Node-testable): pascal, buttonComponent, simpleComponent, componentsJsx.
 * No DOM, no CDP — it only reads the finished spec.
 */
(() => {
  const Mochi = (globalThis.Mochi = globalThis.Mochi || {});
  const D = Mochi.deepScan;
  const code = () => Mochi.deepCode; // code.js loads first (parity order)

  const kebab = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  /** A class name → a React component name: "btn-primary" → "BtnPrimary", "field" → "Field". */
  const pascal = cls => (kebab(cls).split('-').filter(Boolean).map(p => p[0].toUpperCase() + p.slice(1)).join('') || 'Component');
  /** JSX text: plain where it's safe, otherwise a quoted expression so braces/tags can't break it. */
  const jsxText = s => (/^[\w .,:;!?()&'/-]*$/.test(s) ? s : `{${JSON.stringify(s)}}`);

  const GENERIC_LABEL = c => {
    if (c.type === 'button') return ({ primary: 'Primary action', secondary: 'Secondary', ghost: 'Ghost button', link: 'Text link', outline: 'Outline' })[c.variant] || 'Button';
    if (c.type === 'repeated') return c.name || 'Card';
    return c.name || c.type || 'Component';
  };
  const labelOf = (c, ownSite) => (ownSite && c.text && !/^\[/.test(c.text) ? c.text : GENERIC_LABEL(c));

  const classOf = c => code().classFor(c);

  /** One <Button variant size> for every detected button variant/size (the class is built the code.js way). */
  function buttonComponent(buttons, ownSite) {
    if (!buttons.length) return null;
    const variants = [...new Set(buttons.map(b => b.variant || 'primary'))];
    const sizes = [...new Set(buttons.map(b => b.size?.name).filter(Boolean))];
    const defVariant = variants.includes('primary') ? 'primary' : variants[0];
    const note = `// <Button variant size>. Detected variant${variants.length === 1 ? '' : 's'}: ${variants.join(', ')}${sizes.length ? ` · size${sizes.length === 1 ? '' : 's'}: ${sizes.join(', ')}` : ''}.`;
    const label = labelOf(buttons.find(b => (b.variant || 'primary') === defVariant) || buttons[0], ownSite);
    return [
      note,
      `export function Button({ variant = ${JSON.stringify(defVariant)}, size = 'medium', className = '', children, ...props }) {`,
      "  const cls = ['btn', variant, size && size !== 'medium' ? size : null].filter(Boolean).join('-');",
      '  return (',
      `    <button type="button" className={[cls, className].filter(Boolean).join(' ')} {...props}>`,
      `      {children ?? ${JSON.stringify(label)}}`,
      '    </button>',
      '  );',
      '}',
    ].join('\n');
  }

  /** <Field> for inputs. */
  function fieldComponent(inputs, ownSite) {
    if (!inputs.length) return null;
    const ph = (ownSite && inputs[0].text && !/^\[/.test(inputs[0].text)) ? inputs[0].text : 'Text input';
    return [
      '// <Field> — a text input wired to the .field class.',
      "export function Field({ className = '', ...props }) {",
      `  return <input type="text" placeholder=${JSON.stringify(ph)} className={['field', className].filter(Boolean).join(' ')} {...props} />;`,
      '}',
    ].join('\n');
  }

  /** Any other detected component → its own PascalCase wrapper component. */
  function simpleComponent(c, ownSite) {
    const cls = classOf(c);
    const name = pascal(cls);
    const label = labelOf(c, ownSite);
    const body = c.type === 'repeated'
      ? `\n      <h3>{title ?? ${JSON.stringify(label)}}</h3>\n      {children}\n    `
      : '{children}';
    const titleProp = c.type === 'repeated' ? 'title, ' : '';
    return [
      `// <${name}> — the ${c.type}${c.variant ? ` (${c.variant})` : ''} from the scan.`,
      `export function ${name}({ ${titleProp}className = '', children, ...props }) {`,
      `  return (`,
      `    <div className={[${JSON.stringify(cls)}, className].filter(Boolean).join(' ')} {...props}>${body}</div>`,
      `  );`,
      '}',
    ].join('\n');
  }

  function componentsJsx(scan) {
    const own = scan.spec.source?.ownSite;
    const comps = code().uniqueComponents(scan);
    const header = [
      '/* React components from Mochi Deep Scan. Same class names as components.css —',
      '   import that alongside these so the styles, tokens and measured states apply. */',
      "import './components.css';",
      '',
    ];
    if (!comps.length) return header.concat('// No components were detected on this page.', '').join('\n');

    const buttons = comps.filter(c => c.type === 'button');
    const inputs = comps.filter(c => c.type === 'input');
    const others = comps.filter(c => c.type !== 'button' && c.type !== 'input');

    const parts = [];
    const btn = buttonComponent(buttons, own); if (btn) parts.push(btn);
    const fld = fieldComponent(inputs, own); if (fld) parts.push(fld);
    for (const c of others) parts.push(simpleComponent(c, own));

    // A <Preview> so the file renders the moment it is dropped into a React app.
    const demo = [];
    if (buttons.length) {
      for (const b of buttons) {
        const v = b.variant || 'primary', sz = b.size?.name;
        demo.push(`      <Button variant=${JSON.stringify(v)}${sz && sz !== 'medium' ? ` size=${JSON.stringify(sz)}` : ''} />`);
      }
    }
    if (inputs.length) demo.push('      <Field />');
    for (const c of others) demo.push(`      <${pascal(classOf(c))} />`);
    const preview = [
      '// Renders every component — drop <Preview /> into a React app to see them.',
      'export default function Preview() {',
      '  return (',
      `    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, padding: 32, alignItems: 'flex-start' }}>`,
      ...demo,
      '    </div>',
      '  );',
      '}',
    ].join('\n');

    return header.concat(parts.join('\n\n'), '', preview, '').join('\n');
  }

  Mochi.deepJsx = { pascal, jsxText, buttonComponent, fieldComponent, simpleComponent, componentsJsx };

  D.writers = D.writers || [];
  D.writers.push(scan => {
    if (!(scan.spec.components || []).length) return []; // nothing to build
    return [{ name: 'components.jsx', data: componentsJsx(scan) }];
  });

  if (typeof module !== 'undefined') module.exports = Mochi.deepJsx;
})();
