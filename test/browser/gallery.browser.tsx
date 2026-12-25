// runGallery end to end in Chromium: real mounts, real layout, real axe.
import axe from 'axe-core';
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useState,
  type ReactNode,
} from 'react';
import { describe, expect, test } from 'vitest';
import {
  defineCase,
  formatGallery,
  fromStories,
  runGallery,
  type GalleryReport,
} from '../../src/gallery';

// Sized in em, so font-200 can grow it.
const font = { fontFamily: 'sans-serif', fontSize: '0.875em', lineHeight: 1.4 };

/** A label that wraps and grows: it should survive everything. */
function Sturdy({
  label,
  rows,
}: {
  label: string;
  rows: { id: number; name: string | null }[];
}) {
  return (
    <div
      style={{
        ...font,
        overflowWrap: 'anywhere',
        border: '1px solid #ccc',
        padding: 8,
      }}
    >
      <strong>{label}</strong>
      {rows.length === 0 ? (
        <p>No rows.</p>
      ) : (
        <ul>
          {rows.slice(0, 20).map((row) => (
            <li key={row.id}>{row.name ?? '—'}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A fixed-width button that clips its label. */
function TightButton({ children }: { children: string }) {
  return (
    <button
      style={{ ...font, width: 90, whiteSpace: 'nowrap', overflow: 'hidden' }}
    >
      {children}
    </button>
  );
}

function cells(report: GalleryReport, status?: string) {
  return report.cells
    .filter((cell) => !status || cell.status === status)
    .map((cell) => `${cell.case}/${cell.condition}`);
}

function kinds(report: GalleryReport) {
  return report.findings.map((f) => `${f.case}/${f.condition}:${f.kind}`);
}

describe('runGallery', () => {
  test('a sturdy component is clean under every condition that applies', async () => {
    const report = await runGallery([
      defineCase(Sturdy, {
        base: {
          label: 'Members',
          rows: [
            { id: 1, name: 'Ann Lee' },
            { id: 2, name: 'Tomás' },
          ],
        },
        text: ['label'],
        data: ['rows'],
      }),
    ]);
    expect(report.ok, formatGallery(report)).toBe(true);
    expect(report.summary.notApplicable).toBe(1); // img-404: no image slot
    expect(cells(report, 'n/a')).toEqual(['sturdy/img-404']);
    expect(report.summary.clean).toBe(11);
  });

  test('a clipping button is caught under the conditions that grow its label, with replay links', async () => {
    const report = await runGallery(
      [
        defineCase(TightButton, {
          base: { children: 'Save draft' },
          text: ['children'],
          width: 200,
        }),
      ],
      { seed: 's1' },
    );
    expect(report.ok).toBe(false);
    const broken = cells(report, 'broken');
    expect(broken).toEqual(
      expect.arrayContaining([
        'tight-button/long-text',
        'tight-button/unbreakable',
        'tight-button/font-200',
      ]),
    );
    expect(broken).not.toContain('tight-button/base');
    const finding = report.findings.find((f) => f.condition === 'long-text')!;
    expect(finding.kind).toBe('clipped');
    expect(finding.selector).toBe('button');
    expect(finding.rect).toMatchObject({ x: 0, y: 0, width: 90 });
    expect(finding.replay).toBe(
      '?gallery-seed=s1&gallery-case=tight-button&gallery-condition=long-text',
    );
    const text = formatGallery(report);
    expect(text).toContain(
      '✗ tight-button × long-text: clipped button: text needs',
    );
    expect(text).toContain(
      'replay ?gallery-seed=s1&gallery-case=tight-button&gallery-condition=long-text',
    );
    expect(text).toContain('NOT OK');
  });

  test('the same seed gives the same report; another seed rolls other strings', async () => {
    const make = () => [
      defineCase(TightButton, {
        base: { children: 'Save' },
        text: ['children'],
        width: 200,
      }),
    ];
    const strip = (r: GalleryReport) =>
      JSON.stringify(
        r.cells.map((c) => [c.values, c.findings.map((f) => f.kind)]),
      );
    const a = await runGallery(make(), {
      seed: 'same',
      conditions: ['long-text', 'unbreakable', 'rtl'],
    });
    const b = await runGallery(make(), {
      seed: 'same',
      conditions: ['long-text', 'unbreakable', 'rtl'],
    });
    expect(strip(a)).toBe(strip(b));
    const seeds = ['a', 'b', 'c', 'd', 'e', 'f'];
    const values = new Set<string>();
    for (const seed of seeds) {
      const r = await runGallery(make(), {
        seed,
        conditions: ['long-text', 'unbreakable'],
      });
      values.add(JSON.stringify(r.cells.map((c) => c.values)));
    }
    expect(values.size).toBeGreaterThan(1);
  });

  test('a crash is a finding in that cell, with the error, and the rest still run', async () => {
    function Crumbs({ items }: { items: { label: string }[] }) {
      const current = items[items.length - 1]!;
      return <nav style={font}>{current.label}</nav>;
    }
    const report = await runGallery([
      defineCase(Crumbs, {
        base: { items: [{ label: 'Home' }, { label: 'Mugs' }] },
        data: ['items'],
      }),
    ]);
    const crash = report.cells.find((c) => c.condition === 'empty')!;
    expect(crash.status).toBe('broken');
    expect(crash.findings.map((f) => f.kind)).toEqual(['crash']);
    expect(crash.findings[0]!.detail).toMatch(/^rendering threw: TypeError: /);
    expect(crash.error).toContain('TypeError');
    expect(report.cells.find((c) => c.condition === 'long-text')!.status).toBe(
      'clean',
    );
  });

  test('one sample row is enough for null-data to catch a component that reads a null name', async () => {
    type Rows = { rows: { id: string; name: string | null }[] };
    const Names = ({ rows }: Rows) => (
      <ul style={font}>
        {rows.map((row) => (
          <li key={row.id}>{row.name!.toUpperCase()}</li>
        ))}
      </ul>
    );
    // Shows its first row only.
    const Featured = ({ rows }: Rows) => (
      <p style={font}>{rows[0]!.name!.toUpperCase()}</p>
    );
    // Handles a missing name, and insists on the ids it was given.
    const Safe = ({ rows }: Rows) => (
      <ul style={font}>
        {rows.map((row) => {
          if (row.id !== ID) throw new Error(`unknown id ${row.id}`);
          return <li key={row.id}>{row.name ?? '—'}</li>;
        })}
      </ul>
    );
    // Never shows its rows, so there is nothing to say about null in them.
    const Deaf = (_: Rows) => <p style={font}>Members</p>;
    const ID = '6f1c1f0e-3b0a-4f0e-9c56-0d0f6f6b8a11';
    const cases = Object.entries({ Names, Featured, Safe, Deaf }).map(
      ([id, component]) =>
        defineCase(component, {
          id,
          base: { rows: [{ id: ID, name: 'Ann' }] },
          data: ['rows'],
        }),
    );
    const report = await runGallery(cases, { conditions: ['null-data'] });
    const crash = expect.stringMatching(/^rendering threw: TypeError: .*null/);
    expect(
      report.cells
        .filter((cell) => cell.condition === 'null-data')
        .map((c) => [c.case, c.status, ...c.findings.map((f) => f.detail)]),
    ).toEqual([
      ['Names', 'broken', crash],
      ['Featured', 'broken', crash],
      ['Safe', 'clean'],
      ['Deaf', 'unreached'],
    ]);
  });

  test('console.error while a cell renders is a finding', async () => {
    function List({ rows }: { rows: { name: string }[] }) {
      return (
        <ul style={font}>
          {rows.slice(0, 5).map((row) => (
            <li key={row.name}>{row.name}</li>
          ))}
        </ul>
      );
    }
    const report = await runGallery(
      [
        defineCase(List, {
          base: { rows: [{ name: 'Ann' }, { name: 'Bo' }] },
          data: ['rows'],
        }),
      ],
      { conditions: ['huge-data'] },
    );
    // 500 rows repeat the two names, so the names are not unique keys.
    expect(kinds(report)).toEqual(['list/huge-data:console-error']);
    expect(report.findings[0]!.detail).toMatch(
      /^console\.error \(\d+ calls\): .*same key/,
    );
  });

  test('a slot whose value never reaches the screen is unreached, not a pass', async () => {
    function Deaf(_: { label: string }) {
      return <p style={font}>Always the same</p>;
    }
    const report = await runGallery(
      [defineCase(Deaf, { base: { label: 'Hello' }, text: ['label'] })],
      { conditions: ['long-text'] },
    );
    expect(report.ok).toBe(false);
    expect(report.findings).toEqual([]);
    expect(cells(report, 'unreached')).toEqual(['deaf/base', 'deaf/long-text']);
    expect(report.cells[1]!.unreached).toEqual([
      'text slot "label" never showed its value',
    ]);
    expect(formatGallery(report)).toContain(
      '? deaf × long-text: text slot "label" never showed its value. Not counted as a pass.',
    );
  });

  test('font-200 is unreached when text is sized in rem, and checked when it inherits', async () => {
    function Rem({ label }: { label: string }) {
      return <p style={{ fontSize: '1rem', margin: 0 }}>{label}</p>;
    }
    function Em({ label }: { label: string }) {
      return <p style={{ fontSize: '1em', margin: 0 }}>{label}</p>;
    }
    const report = await runGallery(
      [
        defineCase(Rem, { base: { label: 'Hello' }, text: ['label'] }),
        defineCase(Em, { base: { label: 'Hello' }, text: ['label'] }),
      ],
      { conditions: ['font-200'] },
    );
    const rem = report.cells.find(
      (c) => c.case === 'rem' && c.condition === 'font-200',
    )!;
    expect(rem.status).toBe('unreached');
    expect(rem.unreached[0]).toMatch(
      /^The text did not grow: “Hello” stayed 16px\. font-200 doubles/,
    );
    expect(
      report.cells.find((c) => c.case === 'em' && c.condition === 'font-200')!
        .status,
    ).toBe('clean');
  });

  test('breakage already in base is counted once, and marked in every other cell', async () => {
    const report = await runGallery(
      [
        defineCase(TightButton, {
          id: 'always',
          base: { children: 'Speichern und schließen' },
          text: ['children'],
        }),
      ],
      { conditions: ['rtl', 'narrow'] },
    );
    const base = report.cells.find((c) => c.condition === 'base')!;
    expect(base.findings.map((f) => [f.kind, f.inBase])).toEqual([
      ['clipped', false],
    ]);
    const narrow = report.cells.find((c) => c.condition === 'narrow')!;
    expect(narrow.status).toBe('broken');
    expect(narrow.findings.every((f) => f.inBase)).toBe(true);
    expect(report.summary.findings).toBe(
      report.cells.flatMap((c) => c.findings).filter((f) => !f.inBase).length,
    );
    expect(report.findings.filter((f) => f.condition === 'narrow')).toEqual([]);
  });

  test('text cut short in JavaScript with no full text is truncated', async () => {
    function Name({ name }: { name: string }) {
      return (
        <span style={font}>
          {name.length > 14 ? `${name.slice(0, 12)}…` : name}
        </span>
      );
    }
    const report = await runGallery(
      [defineCase(Name, { base: { name: 'Ann Lee' }, text: ['name'] })],
      { conditions: ['long-text'] },
    );
    expect(kinds(report)).toEqual(['name/long-text:truncated']);
    expect(report.findings[0]!.detail).toMatch(
      /^“Maximiliana Wolfeschlegelst…” was cut to 11 characters in JavaScript/,
    );
  });

  test('broken images without a fallback, under img-404 and with no image', async () => {
    function Avatar({ src, name }: { src?: string; name: string }) {
      return (
        <img
          src={src}
          alt={name}
          style={{ width: 40, height: 40, display: 'block' }}
        />
      );
    }
    const report = await runGallery(
      [
        defineCase(Avatar, {
          base: { src: SVG, name: 'Ann Lee' },
          text: ['name'],
          images: ['src'],
        }),
      ],
      { conditions: ['img-404', 'empty'] },
    );
    expect(kinds(report)).toEqual([
      'avatar/img-404:broken-image',
      'avatar/empty:broken-image',
    ]);
  });

  test('an image loaded off the DOM, swapped for initials when it fails, is reached and clean', async () => {
    // Like Radix's Avatar: the <img> appears only once the image has loaded.
    function Preloading({ src, name }: { src?: string; name: string }) {
      const [loaded, setLoaded] = useState<string>();
      useEffect(() => {
        if (!src) return;
        const probe = new Image();
        probe.onload = () => setLoaded(src);
        probe.src = src;
      }, [src]);
      return loaded === src && src ? (
        <img
          src={src}
          alt={name}
          style={{ width: 40, height: 40, display: 'block' }}
        />
      ) : (
        <span role="img" aria-label={name} style={font}>
          AL
        </span>
      );
    }
    const report = await runGallery(
      [
        defineCase(Preloading, {
          base: { src: SVG, name: 'Ann Lee' },
          text: ['name'],
          images: ['src'],
        }),
      ],
      { conditions: ['img-404', 'empty'] },
    );
    expect(report.ok, formatGallery(report)).toBe(true);
  });

  test('ids from useId do not stop a base finding from matching in other cells', async () => {
    function Labelled({ label }: { label: string }) {
      const id = useId();
      return (
        <div
          id={id}
          style={{
            ...font,
            width: 60,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
          }}
        >
          {label}
        </div>
      );
    }
    const report = await runGallery(
      [
        defineCase(Labelled, {
          base: { label: 'Speichern und schließen' },
          text: ['label'],
        }),
      ],
      { conditions: ['rtl'] },
    );
    const rtl = report.cells.find((c) => c.condition === 'rtl')!;
    expect(rtl.findings.map((f) => [f.kind, f.selector, f.inBase])).toEqual([
      ['clipped', 'div', true],
    ]);
    expect(report.summary.findings).toBe(1);
  });

  test('axe findings, scoped to the cell, when axe is passed', async () => {
    function IconButton({ label }: { label: string }) {
      return <button style={font}>{label}</button>;
    }
    const report = await runGallery(
      [defineCase(IconButton, { base: { label: 'Close' }, text: ['label'] })],
      { conditions: ['empty'], axe },
    );
    expect(report.findings.map((f) => [f.condition, f.kind, f.rule])).toEqual([
      ['empty', 'axe', 'button-name'],
    ]);
  });

  test('wrap puts providers around every cell', async () => {
    const Theme = createContext('none');
    function Themed({ label }: { label: string }) {
      return <p style={font}>{`${useContext(Theme)}: ${label}`}</p>;
    }
    const seen: string[] = [];
    const report = await runGallery(
      [defineCase(Themed, { base: { label: 'Hi' }, text: ['label'] })],
      {
        conditions: ['rtl'],
        wrap: (node: ReactNode, cell) => {
          seen.push(cell.condition);
          return <Theme.Provider value="kiln">{node}</Theme.Provider>;
        },
      },
    );
    expect(seen).toEqual(['base', 'rtl']);
    expect(report.ok).toBe(true);
  });

  test('problems with the gallery itself fail it', async () => {
    const report = await runGallery(
      [
        defineCase(Sturdy, {
          base: { label: 'a', rows: [{ id: 1, name: 'x' }] },
          text: ['label'],
          data: ['rows'],
        }),
        defineCase(Sturdy, {
          base: { label: 'b', rows: [] },
          text: ['label'],
          data: ['rows'],
        }),
      ],
      { conditions: ['nope' as never] },
    );
    expect(report.ok).toBe(false);
    expect(report.problems).toEqual([
      'Unknown condition "nope".',
      'Two cases share the id "sturdy"; give one an `id`.',
      'Case "sturdy": data slot "rows" needs a non-empty array in its base props.',
    ]);
  });

  test('fromStories turns composed stories into cases', async () => {
    const Primary = Object.assign(
      (args: { children: string; variant: string }) => (
        <TightButton {...args} />
      ),
      {
        args: { children: 'Save', variant: 'primary' },
        storyName: 'Primary',
        id: 'button--primary',
      },
    );
    const Hidden = Object.assign(() => null, {
      args: {},
      parameters: { chaos: { gallery: { exclude: true } } },
    });
    const cases = fromStories({ Primary, Hidden, notAStory: 3 });
    expect(cases.map((c) => [c.id, c.name, c.text])).toEqual([
      ['button--primary', 'Primary', ['children']],
    ]);
    const report = await runGallery(cases, { conditions: ['unbreakable'] });
    expect(kinds(report)).toEqual(['button--primary/unbreakable:clipped']);
  });

  test('a report is plain data', async () => {
    const report = await runGallery(
      [
        defineCase(TightButton, {
          base: { children: 'Save' },
          text: ['children'],
        }),
      ],
      { conditions: ['long-text'] },
    );
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
  });
});

const SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="tan"/></svg>',
  );
