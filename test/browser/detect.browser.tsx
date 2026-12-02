// Each detector against a fixture that breaks (red) and one that does not
// (green), in a real browser. Fonts are generic families, so the fixtures
// leave wide margins either way.
import { afterEach, describe, expect, test } from 'vitest';
import { detectLayout } from '../../src/gallery/detect';

let container: HTMLElement;

function render(html: string, width = 240): HTMLElement {
  container = document.createElement('div');
  container.style.cssText = `position:relative;display:flow-root;width:${width}px;font:14px/1.4 sans-serif`;
  container.innerHTML = html;
  document.body.appendChild(container);
  return container;
}

async function images() {
  await Promise.all(
    Array.from(container.querySelectorAll('img')).map((img) =>
      img.complete
        ? undefined
        : new Promise((r) => img.addEventListener('error', r)),
    ),
  );
}

const found = () => detectLayout(container).map((d) => d.kind);

afterEach(() => container?.remove());

const LONG = 'Speichern und schließen und noch viel mehr';

describe('clipped', () => {
  test('a fixed-width button with overflow hidden cuts its label', () => {
    render(
      `<button style="width:100px;white-space:nowrap;overflow:hidden">${LONG}</button>`,
    );
    const [finding] = detectLayout(container);
    expect(finding?.kind).toBe('clipped');
    expect(finding?.detail).toMatch(/^text needs \d+×\d+, has \d+×\d+$/);
  });

  test('a fixed height cuts wrapped lines', () => {
    render(
      `<div style="width:100px;height:20px;overflow:hidden">${LONG}</div>`,
    );
    expect(found()).toEqual(['clipped']);
  });

  test('a button that grows or wraps is fine', () => {
    render(
      `<button style="min-width:100px;max-width:100%;overflow-wrap:anywhere">${LONG}</button>`,
    );
    expect(found()).toEqual([]);
  });

  test('clipping that cuts only decoration is fine', () => {
    render(
      `<div style="width:80px;height:40px;overflow:hidden;border-radius:50%"><div style="width:120px;height:60px;background:tan"></div></div>`,
    );
    expect(found()).toEqual([]);
  });

  test('a scroll container is meant to overflow', () => {
    render(
      `<div style="width:100px;overflow-x:auto;white-space:nowrap">${LONG}</div>`,
    );
    expect(found()).toEqual([]);
  });

  test('a tight line height does not count as clipping', () => {
    render(
      `<div style="height:14px;line-height:14px;overflow:hidden">Save</div>`,
    );
    expect(found()).toEqual([]);
  });

  test('visually hidden text is skipped', () => {
    render(
      `<span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap">${LONG}</span>`,
    );
    expect(found()).toEqual([]);
  });

  test('data-chaos-allow opts out', () => {
    render(
      `<button data-chaos-allow="clipped" style="width:100px;white-space:nowrap;overflow:hidden">${LONG}</button>`,
    );
    expect(found()).toEqual([]);
  });
});

describe('truncated', () => {
  const ellipsis =
    'width:100px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';

  test('an ellipsis with no full text anywhere', () => {
    render(
      `<div style="${ellipsis}">Maximiliana Wolfeschlegelsteinhausenbergerdorff</div>`,
    );
    const [finding] = detectLayout(container);
    expect(finding?.kind).toBe('truncated');
    expect(finding?.detail).toContain('Maximiliana');
  });

  test('a line clamp with no full text', () => {
    render(
      `<div style="width:100px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden">${LONG} ${LONG}</div>`,
    );
    expect(found()).toEqual(['truncated']);
  });

  test('a title with the full text is fine', () => {
    render(
      `<div title="Maximiliana Wolfeschlegelsteinhausenbergerdorff" style="${ellipsis}">Maximiliana Wolfeschlegelsteinhausenbergerdorff</div>`,
    );
    expect(found()).toEqual([]);
  });

  test('an aria-label on an ancestor with the full text is fine', () => {
    render(
      `<a href="#" aria-label="Profile of Maximiliana Wolfeschlegelsteinhausenbergerdorff"><div style="${ellipsis}">Maximiliana Wolfeschlegelsteinhausenbergerdorff</div></a>`,
    );
    expect(found()).toEqual([]);
  });

  test('an ellipsis that is not needed is fine', () => {
    render(`<div style="${ellipsis}">Ann Lee</div>`);
    expect(found()).toEqual([]);
  });
});

describe('overflow', () => {
  test('a fixed-width badge whose label sticks out of it', () => {
    render(
      `<span style="display:inline-block;width:40px;white-space:nowrap;background:#eee">Administrator</span>`,
    );
    expect(found()).toEqual(['overflow']);
  });

  test('a badge that grows is fine', () => {
    render(
      `<span style="display:inline-block;background:#eee">Administrator</span>`,
    );
    expect(found()).toEqual([]);
  });
});

describe('escapes-container', () => {
  test('a nowrap table wider than its column', () => {
    render(
      `<table><tr><td style="white-space:nowrap">maximiliana.wolfeschlegelsteinhausen@kiln.example</td></tr></table>`,
      200,
    );
    const findings = detectLayout(container);
    expect(findings.map((f) => f.kind)).toEqual(['escapes-container']);
    expect(findings[0]?.element.tagName).toBe('TABLE');
    expect(findings[0]?.detail).toMatch(
      /pokes \d+px out of the 200px container/,
    );
  });

  test('the same table in a scroll wrapper is fine', () => {
    render(
      `<div style="overflow-x:auto"><table><tr><td style="white-space:nowrap">maximiliana.wolfeschlegelsteinhausen@kiln.example</td></tr></table></div>`,
      200,
    );
    expect(found()).toEqual([]);
  });

  test('an unbreakable word in a plain paragraph', () => {
    render(
      `<p>Rechtsschutzversicherungsgesellschaftenvorstandsvorsitzender</p>`,
      200,
    );
    expect(found()).toEqual(['escapes-container']);
  });

  test('a positioned badge hanging off a corner is decoration', () => {
    render(
      `<div style="position:relative;width:200px;height:40px"><span style="position:absolute;right:-8px;top:-8px">3</span></div>`,
      200,
    );
    expect(found()).toEqual([]);
  });

  test('rtl content poking out of the left side', () => {
    render(
      `<div dir="rtl"><p style="white-space:nowrap">تعذّر إتمام الدفع لأن البنك المُصدِر رفض البطاقة</p></div>`,
      120,
    );
    expect(found()).toEqual(['escapes-container']);
  });
});

describe('overlap', () => {
  test('an absolutely positioned action over a long message', () => {
    render(
      `<div style="position:relative;padding-right:40px">${LONG} ${LONG}<button style="position:absolute;right:0;top:0;width:120px">Rückgängig machen</button></div>`,
    );
    const [finding] = detectLayout(container).filter(
      (f) => f.kind === 'overlap',
    );
    expect(finding?.detail).toContain('Rückgängig');
  });

  test('a float beside a name in rtl does not collide when there is room', () => {
    render(
      `<div dir="rtl"><span style="float:left">Admin</span><div>יעל כהן</div></div>`,
    );
    expect(found()).toEqual([]);
  });

  test('adjacent inline text does not overlap', () => {
    render(`<p>Hello <b>there</b>, <i>friend</i>. ${LONG}</p>`);
    expect(found()).toEqual([]);
  });

  test('text hidden by an ellipsis does not count', () => {
    render(
      `<div style="display:flex;gap:4px"><div style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${LONG}">${LONG}</div><span>Admin</span></div>`,
    );
    expect(found()).toEqual([]);
  });
});

describe('broken-image', () => {
  const BROKEN = 'data:image/png;base64,cmVhY3QtY2hhb3M=';

  test('a failed image left on screen', async () => {
    render(
      `<img src="${BROKEN}" alt="Ann Lee" style="width:40px;height:40px">`,
    );
    await images();
    const [finding] = detectLayout(container);
    expect(finding?.kind).toBe('broken-image');
    expect(finding?.detail).toContain('failed to load');
  });

  test('an image with no source', () => {
    render(
      `<img alt="" style="width:40px;height:40px;display:block;background:#eee">`,
    );
    expect(found()).toEqual(['broken-image']);
  });

  test('a failed image that is hidden for a fallback is fine', async () => {
    render(`<img src="${BROKEN}" alt="" style="display:none"><span>AL</span>`);
    await images();
    expect(found()).toEqual([]);
  });

  test('initials showing through a transparent alt="" image are a fallback', async () => {
    render(
      `<div style="position:relative;width:40px;height:40px"><span style="position:absolute;inset:0;display:grid;place-items:center">AL</span><img src="${BROKEN}" alt="" style="position:absolute;inset:0;width:40px;height:40px"></div>`,
    );
    await images();
    expect(found()).toEqual([]);
  });
});
