// The gallery's pure parts: hostile content, the condition plan, cases from
// stories, and the text report. The detectors need real layout and are
// tested in Chromium (test/browser, `npm run test:browser`).
import { describe, expect, test } from 'vitest';
import { createElement } from 'react';
import {
  CONDITIONS,
  defineCase,
  formatGallery,
  fromStories,
  readGalleryReplayFromLocation,
  replayQuery,
  type GalleryReport,
} from '../src/gallery';
import { planCell } from '../src/gallery/conditions';
import { inferSlots } from '../src/gallery/cases';
import {
  BROKEN_IMAGE,
  LONG,
  longText,
  pseudoLocalize,
  rtlText,
  UNBREAKABLE,
} from '../src/gallery/corpus';
import { random } from '../src/gallery/random';
import type { ConditionId } from '../src/gallery/types';
import { changesIn, textFrom } from '../src/gallery/rows';
import { buildReport, resolveConditions } from '../src/gallery/run';

const Button = (props: { children: string; variant?: string }) =>
  createElement('button', null, props.children);
const Table = (props: {
  caption: string;
  rows: { id: number; name: string; email: string }[];
}) => createElement('table', null, props.caption, props.rows.length);
const Avatar = (props: { src: string; name: string }) =>
  createElement('img', { alt: props.name, src: props.src });

const rows = [
  { id: 1, name: 'Ann Lee', email: 'ann@kiln.example' },
  { id: 2, name: 'Tomás Ruiz', email: 'tomas@kiln.example' },
];
const table = defineCase(Table, {
  base: { caption: 'Members', rows },
  text: ['caption'],
  data: ['rows'],
  width: 480,
});
const button = defineCase(Button, {
  base: { children: 'Save draft', variant: 'primary' },
  text: ['children'],
  width: 240,
});
const avatar = defineCase(Avatar, {
  base: { src: '/ann.png', name: 'Ann Lee' },
  text: ['name'],
  images: ['src'],
});

describe('hostile content', () => {
  test('pseudo-localization accents letters, doubles vowels and brackets the text', () => {
    expect(pseudoLocalize('Save draft')).toBe('[Şȧȧṽḗḗ ḓřȧȧƒŧ]');
    expect(pseudoLocalize('')).toBe('');
    expect(pseudoLocalize('3 items')).toBe('[3 īīŧḗḗḿş]');
  });

  test('long text is at least three times as long, from real strings', () => {
    for (const base of ['Save', 'Ann Lee', 'Your order shipped yesterday']) {
      for (const seed of ['a', 'b', 'c', 'd']) {
        const text = longText(base, random(seed));
        expect(text.length).toBeGreaterThanOrEqual(
          Math.max(base.length * 3, 12),
        );
        expect(LONG.some((phrase) => text.includes(phrase))).toBe(true);
      }
    }
  });

  test('right-to-left text is close in length to the base', () => {
    expect(rtlText('Ann', random('x')).length).toBeLessThanOrEqual(7);
    expect(
      rtlText('Unfortunately the payment failed', random('x')).length,
    ).toBeGreaterThan(20);
  });

  test('the generator is seeded', () => {
    const a = random('seed', 'case');
    const b = random('seed', 'case');
    expect([a.next(), a.next(), a.next()]).toEqual([
      b.next(),
      b.next(),
      b.next(),
    ]);
    expect(random('other').next()).not.toBe(random('seed', 'case').next());
  });
});

describe('the condition plan', () => {
  test('base renders the case as declared', () => {
    const plan = planCell(button, 'base', 's');
    expect(plan).toMatchObject({
      applies: true,
      width: 240,
      dir: undefined,
      fontScale: 1,
    });
    expect(plan.props).toEqual({ children: 'Save draft', variant: 'primary' });
  });

  test('text conditions replace only the text slots', () => {
    const plan = planCell(button, 'unbreakable', 's');
    expect(UNBREAKABLE).toContain(plan.props.children);
    expect(plan.props.variant).toBe('primary');
    expect(plan.values).toEqual({ children: plan.props.children });
  });

  test('rtl sets the direction, narrow halves the width up to 320, font-200 doubles the font', () => {
    expect(planCell(button, 'rtl', 's').dir).toBe('rtl');
    expect(planCell(button, 'narrow', 's').width).toBe(120);
    expect(
      planCell(
        defineCase(Button, { base: { children: 'x' }, width: 1000 }),
        'narrow',
        's',
      ).width,
    ).toBe(320);
    expect(planCell(button, 'font-200', 's').fontScale).toBe(2);
  });

  test('text conditions also reach the text in rows, but not ids', () => {
    const plan = planCell(table, 'pseudo', 's');
    expect(plan.props.rows).toEqual([
      { id: 1, name: '[ȦȦƞƞ Ŀḗḗḗḗ]', email: '[ȧȧƞƞ@ķīīŀƞ.ḗḗẋȧȧḿƥŀḗḗ]' },
      { id: 2, name: '[Ŧǿǿḿáş Řŭŭīīẑ]', email: '[ŧǿǿḿȧȧş@ķīīŀƞ.ḗḗẋȧȧḿƥŀḗḗ]' },
    ]);
  });

  test('an id is not text to replace, however it is spelled', () => {
    const rows = [{ member_id: 'm_1', userID: 'u_1', paid: 'Yes' }];
    const plan = (condition: ConditionId) =>
      planCell(defineCase(Table as never, { base: { rows }, data: ['rows'] } as never), condition, 's'); // prettier-ignore
    expect(plan('pseudo').props.rows).toEqual([
      { member_id: 'm_1', userID: 'u_1', paid: pseudoLocalize('Yes') },
    ]);
    expect(plan('base').expect[0]!.values).toEqual(['Yes']);
    const many = plan('huge-data').props.rows as typeof rows;
    expect(new Set(many.map((row) => row.member_id)).size).toBe(500);
  });

  const rowsUnder = (condition: ConditionId, rows: unknown[], keep: string[] = []) =>
    planCell(defineCase(Table as never, { base: { rows }, data: ['rows'], keep } as never), condition, 's'); // prettier-ignore
  const TEXT = ['long-text', 'unbreakable', 'pseudo', 'emoji', 'rtl'] as const;

  test.each([
    ['ids', { uid: 'u1', userUid: 'u1', userUID: 'u1', user_uid: 'u1', order_uuid: 'o1', orderUuid: 'o1', UUID: 'o1', rowGuid: 'g1' }],
    ['a date', { on: '2026-12-31', AT: '2026-02-01' }],
    ['a date and time', { a: '2026-12-31T10:00:00Z', b: '2026-12-31T10:00:00.123456+01:00', c: '2026-12-31T10:00', d: '2026-12-31T10:00:00-0600' }],
    ['a date from a database', { a: '2026-12-31 10:00:00', b: '2026-12-31 10:00:00.5+00', c: '2026-12-31 10:00:00 UTC' }],
    ['other machine forms', { a: '20261231T100000Z', b: 'Thu, 31 Dec 2026 10:00:00 GMT', c: '2026-12-31T10:00:00+01:00[Europe/Paris]' }],
    ['String(date)', { a: 'Thu Dec 31 2026 10:00:00 GMT+0100 (Central European Standard Time)', b: 'Thu Dec 31 2026 10:00:00 GMT-0600' }],
    ['a time, a month, a week', { opens: '09:30', closes: '18:00:00', month: '2026-12', week: '2026-W53' }],
  ])('text conditions leave %s alone, whatever the field is called', (_, row) => {
    for (const condition of TEXT)
      expect(rowsUnder(condition, [{ ...row, title: 'Mug' }]).props.rows).toEqual([
        { ...row, title: expect.not.stringMatching(/^Mug$/) },
      ]);
    // Alone, they leave nothing to test: a dash, not a pass. rtl still turns the container.
    const applies = TEXT.filter((id) => rowsUnder(id, [row]).applies);
    expect(applies).toEqual(['rtl']);
    expect(rowsUnder('base', [{ ...row, title: 'Mug' }]).expect[0]!.values).toEqual(['Mug']);
  }); // prettier-ignore

  test.each([
    'Shipped 2026-12-31', '2026-12-31 (late)', '2026-13-01', '2026-12-32', '2019-20', '1984', '31/12/2026',
    'Dec 31, 2026', 'Thu, 31 Dec 2026', 'Thu Dec 31 2026', '9:30', '25:00', '09:30 to 18:00', '20261231', 'paid', 'EUR', '129.00', 'fluid',
  ])('text that is no machine-written date is replaced: %s', (text) => {
    for (const condition of TEXT) {
      const plan = rowsUnder(condition, [{ fluid: text, status: text }]);
      const [row] = plan.props.rows as Record<string, string>[];
      expect(row!.fluid).not.toBe(text);
      expect(row!.status).not.toBe(text);
      const [plain] = rowsUnder(condition, [text]).props.rows as string[];
      expect(plain).not.toBe(text);
    }
    expect(rowsUnder('pseudo', ['2026-12-31']).props.rows).toEqual(['2026-12-31']);
  }); // prettier-ignore

  test('a seed gives a title the string it gave before 2.4, beside a uid, a date and a code', () => {
    // Printed by 2.3.3.
    const rows = [{ uid: 'u1', at: '2026-12-31', status: 'paid', title: 'Mug' }]; // prettier-ignore
    const title = (keep: string[]) =>
      (rowsUnder('long-text', rows, keep).props.rows as typeof rows)[0]!.title;
    for (const keep of [[], ['status']])
      expect(title(keep)).toMatch(/^Unfortunately we could not process/);
    // And so for rows that are plain strings.
    const plain = (first: string) =>
      (rowsUnder('long-text', [first, 'Not scheduled']).props.rows as string[])[1]; // prettier-ignore
    expect(plain('2026-12-31')).toBe(plain('2026-12-3x'));
  });

  test('keep names fields whose text is left alone, and changes nothing else', () => {
    const rows = [
      { id: 1, status: 'paid', title: 'Mug', currency: 'EUR' },
      { id: 2, status: 'due', title: 'Bowl', currency: 'USD' },
    ];
    for (const condition of TEXT) {
      const all = rowsUnder(condition, rows).props.rows as typeof rows;
      const some = rowsUnder(condition, rows, ['status', 'currency']);
      expect(some.props.rows).toEqual(
        rows.map((row, i) => ({ ...row, title: all[i]!.title })),
      );
      expect(some.expect[0]!.values).toEqual(all.map((row) => row.title));
    }
    const codes = rows.map(({ id, status }) => ({ id, status }));
    expect(rowsUnder('emoji', codes, ['status']).applies).toBe(false);
    // null is what an API really sends, so it still comes.
    expect(rowsUnder('null-data', codes, ['status']).props.rows).toEqual([
      { id: 1, status: 'paid' },
      { id: 2, status: null },
    ]);
  });

  test('null-data nulls half of every field, keeping ids', () => {
    const nulled = planCell(table, 'null-data', 's').props.rows as Record<
      string,
      unknown
    >[];
    expect(nulled).toEqual([
      { id: 1, name: 'Ann Lee', email: null },
      { id: 2, name: null, email: 'tomas@kiln.example' },
    ]);
  });

  const nulledRows = (rows: unknown[]) =>
    planCell(defineCase(Table as never, { base: { rows }, data: ['rows'] } as never), 'null-data', 's')
      .props.rows; // prettier-ignore
  // Each field that is not an id must be null in a row that had a value for
  // it, or the cell would be a pass that never tested that field.
  test.each<[string, unknown[], unknown[]]>([
    ['one row', [{ id: 1, name: 'Ann' }], [{ id: 1, name: null }]],
    [
      'one row with other ids and falsy values',
      [{ id: 'a', teamId: 7, name: 'Ann', age: 0, admin: false, note: '' }],
      [{ id: 'a', teamId: 7, name: null, age: null, admin: null, note: null }],
    ],
    [
      'one row with ids in every spelling, and words that end like one',
      [{ _id: 'a', ID: 1, member_id: 7, userID: 8, ORG_ID: 9, paid: 1, PAID: 2, grid: 3 }],
      [{ _id: 'a', ID: 1, member_id: 7, userID: 8, ORG_ID: 9, paid: null, PAID: null, grid: null }],
    ], // prettier-ignore
    [
      'rows that already hold null',
      [
        { id: 1, name: 'Ann', role: null },
        { id: 2, name: null, role: 'Potter' },
      ],
      [
        { id: 1, name: null, role: null },
        { id: 2, name: null, role: null },
      ],
    ],
    [
      'a field that only one row has',
      [
        { id: 1, name: 'Ann' },
        { id: 2, name: 'Bo', nick: 'B' },
      ],
      [
        { id: 1, name: 'Ann' },
        { id: 2, name: null, nick: null },
      ],
    ],
    [
      'fields in another order',
      [
        { id: 1, name: 'Ann', role: 'Owner' },
        { id: 2, role: 'Potter', name: 'Bo' },
      ],
      [
        { id: 1, name: 'Ann', role: null },
        { id: 2, role: 'Potter', name: null },
      ],
    ],
    ['one plain value', ['Ann'], [null]],
    ['plain values', [3, 4, 5], [null, 4, null]],
    ['a plain value beside null', [null, 'Ann'], [null, null]],
  ])('null-data nulls every field: %s', (_, rows, nulled) => {
    expect(nulledRows(rows)).toEqual(nulled);
  });

  test('null-data is n/a when no data slot has anything to null', () => {
    const applies = (base: Record<string, unknown[]>) =>
      planCell(
        defineCase(Table as never, { base, data: Object.keys(base) } as never),
        'null-data',
        's',
      ).applies;
    expect(applies({ rows: [{ id: 1 }, { id: 2, teamId: 7 }] })).toBe(false);
    expect(applies({ rows: [{ id: 1, name: null, nick: undefined }] })).toBe(
      false,
    );
    expect(applies({ rows: [null, null] })).toBe(false);
    expect(applies({ rows: [{ id: 1 }], more: [{ id: 1 }] })).toBe(false);
    expect(applies({ rows: [{ id: 1 }], more: [{ id: 1, name: 'Ann' }] })).toBe(
      true,
    );
  });

  test('empty is n/a when the case is already empty', () => {
    const blank = defineCase(Avatar, {
      base: { src: undefined as never, name: '' },
      text: ['name'],
      images: ['src'],
    });
    expect(planCell(blank, 'empty', 's').applies).toBe(false);
    expect(planCell(avatar, 'empty', 's').applies).toBe(true);
  });

  test('huge-data makes 500 rows with unique ids', () => {
    const many = planCell(table, 'huge-data', 's').props.rows as {
      id: number;
    }[];
    expect(many).toHaveLength(500);
    expect(new Set(many.map((row) => row.id)).size).toBe(500);
    expect(planCell(table, 'huge-data', 's').values.rows).toBe('500 rows');
  });

  const manyIds = (...ids: unknown[]) =>
    (
      planCell(
        defineCase(Table as never, { base: { rows: ids.map((id) => ({ id })) }, data: ['rows'] } as never),
        'huge-data',
        's',
      ).props.rows as { id: unknown }[]
    ).map((row) => row.id); // prettier-ignore
  const uuid =
    /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;

  // A component may parse or check its ids: one made up for a new row must
  // pass wherever the sample did.
  test.each<[string, string[], RegExp]>([
    ['digits', ['42'], /^[1-9]\d*$/],
    ['digits that are near each other', ['41', '42', '44'], /^[1-9]\d*$/],
    ['leading zeros', ['0042', '0043'], /^0\d{3}$/],
    ['more digits than a number holds', ['1234567890123456789'], /^\d{19}$/],
    ['a prefix', ['usr_42', 'usr_9'], /^usr_[1-9]\d*$/],
    ['a word and a number', ['card1', 'card2'], /^card[1-9]\d*$/],
    ['a UUID', ['6f1c2d9e-8b7a-4c3d-9e2f-1a2b3c4d5e6f'], uuid],
    ['a UUID of one digit', ['99999999-9999-4999-8999-999999999999'], uuid],
    ['a UUID of one letter', ['ffffffff-ffff-4fff-bfff-ffffffffffff'], uuid],
    [
      'UUIDs that are near each other',
      ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'],
      uuid,
    ],
    ['a UUID in capitals', ['6F1C2D9E-8B7A-4C3D-9E2F-1A2B3C4D5E6F'], /^[\dA-F-]{36}$/],
    ['a UUID without dashes', ['6f1c2d9e8b7a4c3d9e2f1a2b3c4d5e6f'], /^6f1c2d9e8b7a4c3d9e2f[\da-f]{12}$/],
    ['a ULID', ['01ARZ3NDEKTSV4RRFFQ69G5FAV'], /^01ARZ3NDEK[\dA-HJKMNP-TV-Z]{16}$/],
    ['an ObjectId', ['507f1f77bcf86cd799439011'], /^507f1f77[\da-f]{16}$/],
    ['a random part behind a prefix', ['cus_NffrFeUfNV2Hib'], /^cus_[\da-zA-Z]{14}$/],
    ['a word', ['mug', 'cafe'], /^(mug|cafe)(-\d+)?$/],
  ])('huge-data makes ids of the same form: %s', (_, samples, form) => {
    const ids = manyIds(...samples);
    expect(ids.slice(0, samples.length)).toEqual(samples);
    expect(new Set(ids).size).toBe(500);
    for (const id of ids) expect(id).toMatch(form);
    expect(manyIds(...samples)).toEqual(ids);
  }); // prettier-ignore

  test('huge-data keeps an id that is a safe integer safe', () => {
    const max = Number.MAX_SAFE_INTEGER;
    for (const samples of [[max], [max - 100_000, max], [1, 100_001]]) {
      expect(manyIds(...samples).slice(0, samples.length)).toEqual(samples);
      for (const ids of [
        manyIds(...samples),
        manyIds(...samples.map(String)),
      ]) {
        expect(new Set(ids.map(Number)).size).toBe(500);
        expect(ids.every((id) => Number.isSafeInteger(Number(id)))).toBe(true);
      }
    }
  });

  test('huge-data never gives two rows one React key', () => {
    const ids = manyIds(1, '200001', 'a', 'a-3', null, null);
    expect(ids.slice(0, 6)).toEqual([1, '200001', 'a', 'a-3', null, null]);
    const own = ids.filter((id) => id !== null).map(String);
    expect(new Set(own).size).toBe(own.length);
  });

  test('huge-data gives a bigint id a new bigint, as it does a number', () => {
    const big = 9007199254740993n; // not a safe integer
    for (const samples of [[7n], [1n, 100_001n], [big], [7, 200_007n]]) {
      const ids = manyIds(...samples);
      expect(ids.slice(0, samples.length)).toEqual(samples);
      expect(new Set(ids.map(String)).size).toBe(500);
      expect(ids.map((id) => typeof id)).toEqual(
        ids.map((_, i) => typeof samples[i % samples.length]),
      );
    }
  });

  test('huge-data applies to a case that has 500 rows already', () => {
    const rows = Array.from({ length: 500 }, (_, i) => ({ id: `r${i}` }));
    const plan = planCell(
      defineCase(Table as never, { base: { rows }, data: ['rows'] } as never),
      'huge-data',
      's',
    );
    expect(plan.applies).toBe(true);
    expect(plan.props.rows).toEqual(rows);
  });

  test('huge-data gives each new row its own id in every id field, and keeps null', () => {
    const rows = [
      { id: 'a1', userId: '7', parentId: null },
      { id: 'a2', userId: '7', parentId: 'a1' },
    ];
    const many = planCell(
      defineCase(Table as never, { base: { rows }, data: ['rows'] } as never),
      'huge-data',
      's',
    ).props.rows as typeof rows;
    expect(many.slice(0, 2)).toEqual(rows);
    expect(new Set(many.map((row) => row.userId)).size).toBe(499);
    expect(many.filter((row) => row.parentId === null)).toHaveLength(250);
  });

  test('empty clears text, rows and images', () => {
    expect(planCell(table, 'empty', 's').props).toMatchObject({
      caption: '',
      rows: [],
    });
    expect(planCell(avatar, 'empty', 's').props).toEqual({
      src: undefined,
      name: '',
    });
  });

  test('img-404 points every image slot at an image that fails', () => {
    expect(planCell(avatar, 'img-404', 's').props.src).toBe(BROKEN_IMAGE);
  });

  test('a condition that changes nothing does not apply', () => {
    const applies = (c: typeof button) =>
      CONDITIONS.filter(({ id }) => planCell(c, id, 's').applies).map(
        ({ id }) => id,
      );
    expect(applies(button)).toEqual([
      'base', 'long-text', 'unbreakable', 'pseudo', 'emoji', 'rtl', 'empty', 'narrow', 'font-200',
    ]); // prettier-ignore
    expect(applies(table)).not.toContain('img-404');
    expect(applies(avatar)).toContain('img-404');
    expect(applies(avatar)).not.toContain('huge-data');
    const skipping = defineCase(Button, {
      base: { children: 'x' },
      text: ['children'],
      skip: ['emoji', 'base'],
    });
    expect(applies(skipping)).not.toContain('emoji');
    expect(applies(skipping)).toContain('base'); // base always runs
  });

  test('the same seed plans the same cells; another seed differs somewhere', () => {
    const plans = (seed: string) =>
      JSON.stringify(
        CONDITIONS.map(({ id }) => planCell(table, id, seed).props),
      );
    expect(plans('kiln')).toBe(plans('kiln'));
    expect(
      ['a', 'b', 'c', 'd', 'e'].map(plans).some((p) => p !== plans('kiln')),
    ).toBe(true);
  });
});

describe('cases', () => {
  test('defineCase names a case after its component', () => {
    function UserCard() {
      return null;
    }
    expect(defineCase(UserCard, { base: {} })).toMatchObject({
      id: 'user-card',
      name: 'UserCard',
      width: 320,
    });
    expect(
      defineCase(UserCard, { base: {}, id: 'card', name: 'Card' }),
    ).toMatchObject({ id: 'card', name: 'Card' });
  });

  test('any component is accepted, and a typed one catches a misspelt name', () => {
    // As when an import does not resolve, or comes from JavaScript without types.
    const Untyped: any = () => null;
    const base = { rows, caption: 'Members' };
    const named = { base, text: ['caption'], data: ['rows'], images: ['src'], keep: ['name'] } as const; // prettier-ignore
    expect(defineCase(Untyped, named)).toMatchObject(named);
    // @ts-expect-error: no such prop
    defineCase(Table, { base, data: ['rowz'] });
    // @ts-expect-error: no such prop
    defineCase(Table, { base, text: ['captoin'] });
    // @ts-expect-error: no such field in the rows
    defineCase(Table, { base, data: ['rows'], keep: ['nmae'] });
    // @ts-expect-error: a prop is missing
    defineCase(Table, { base: { rows } });
  });

  test('inferSlots reads text, images and data from args, and leaves the rest', () => {
    expect(
      inferSlots({
        children: 'Save',
        label: 'x',
        variant: 'primary',
        size: 'sm',
        className: 'btn primary',
        href: '/mugs',
        name: 'Ann Lee',
        avatarUrl: 'https://example.com/a.png',
        src: 'not a url at all',
        items: [{ label: 'Home' }],
        disabled: false,
        count: 3,
        tone: 'Warm Clay',
        state: 'open',
      }),
    ).toEqual({
      text: ['children', 'label', 'name', 'src'],
      images: ['avatarUrl'],
      data: ['items'],
    });
  });

  test('fromStories reads args, story parameters and options', () => {
    const story = (args: Record<string, unknown>, extra: object = {}) =>
      Object.assign(() => null, { args, ...extra });
    const cases = fromStories(
      {
        Primary: story(
          { children: 'Save', variant: 'primary' },
          { id: 'button--primary' },
        ),
        Long: story(
          { children: 'Save' },
          {
            storyName: 'Long label',
            parameters: {
              chaos: {
                gallery: { width: 120, skip: ['rtl'], keep: ['status'] },
              },
            },
          },
        ),
        Hidden: story(
          {},
          { parameters: { chaos: { gallery: { exclude: true } } } },
        ),
        meta: { title: 'not a story' },
      },
      { prefix: 'kiln/' },
    );
    expect(cases.map(({ keep }) => keep)).toEqual([[], ['status']]);
    expect(
      cases.map(({ id, name, text, width, skip }) => ({
        id,
        name,
        text,
        width,
        skip,
      })),
    ).toEqual([
      {
        id: 'kiln/button--primary',
        name: 'Primary',
        text: ['children'],
        width: 320,
        skip: [],
      },
      {
        id: 'kiln/long',
        name: 'Long label',
        text: ['children'],
        width: 120,
        skip: ['rtl'],
      },
    ]);
  });
});

describe('the report', () => {
  test('resolveConditions puts base first and reports unknown ids', () => {
    expect(resolveConditions([button], ['rtl', 'base', 'rtl'])).toEqual({
      conditions: ['base', 'rtl'],
      problems: [],
    });
    expect(resolveConditions([], ['wat' as never]).problems).toEqual([
      'Unknown condition "wat".',
      'The gallery has no cases.',
    ]);
  });

  test('a name in keep that no row has is a problem, and one that changes nothing is not', () => {
    const rows = [
      { id: 1, status: null, total: 3, at: '2026-12-31', customer: {} },
      { id: 2, status: 'paid', total: 4, at: '2026-12-31', customer: {} },
    ];
    const problems = (keep: string[], data = ['rows']) =>
      resolveConditions([defineCase(Table as never, { id: 'orders', base: { rows }, data, keep } as never)], [])
        .problems; // prettier-ignore
    expect(problems(['status'])).toEqual([]);
    expect(problems(['statsu', 'rows'])).toEqual([
      'Case "orders": keep names "statsu", but no row in its data slots has that field.',
      'Case "orders": keep names "rows", but no row in its data slots has that field.',
    ]);
    expect(problems(['id', 'total', 'at', 'customer'])).toEqual([]);
    expect(problems(['status'], [])).toHaveLength(1);
  });

  test('a case made by hand, without keep, still works', () => {
    const { keep: _, ...old } = table;
    expect(resolveConditions([old], []).problems).toEqual([]);
    expect(planCell(old, 'emoji', 's').applies).toBe(true);
  });

  test('replay links round-trip through the URL', () => {
    const query = replayQuery('kiln ui', 'button', 'long-text');
    expect(query).toBe(
      '?gallery-seed=kiln+ui&gallery-case=button&gallery-condition=long-text',
    );
    window.history.replaceState(null, '', `/gallery${query}&ds=buggy`);
    expect(readGalleryReplayFromLocation()).toEqual({
      seed: 'kiln ui',
      case: 'button',
      condition: 'long-text',
    });
    window.history.replaceState(null, '', '/');
  });

  test('formatGallery prints the matrix, each finding with its value and replay, and what is unreached', () => {
    const replay = replayQuery('s', 'button', 'long-text');
    const report: GalleryReport = buildReport(
      's',
      [button],
      ['base', 'long-text', 'img-404', 'font-200'],
      [
        {
          case: 'button',
          condition: 'base',
          status: 'clean',
          width: 240,
          findings: [],
          unreached: [],
          values: { children: 'Save draft' },
          replay: '',
        },
        {
          case: 'button',
          condition: 'long-text',
          status: 'broken',
          width: 240,
          findings: [
            {
              case: 'button',
              condition: 'long-text',
              kind: 'clipped',
              selector: 'button.kiln-button',
              rect: { x: 0, y: 0, width: 120, height: 36 },
              detail: 'text needs 300×36, has 120×36',
              inBase: false,
              replay,
            },
          ],
          unreached: [],
          values: { children: 'Speichern und schließen' },
          replay,
        },
        {
          case: 'button',
          condition: 'img-404',
          status: 'n/a',
          width: 240,
          findings: [],
          unreached: [],
          values: {},
          replay: '',
        },
        {
          case: 'button',
          condition: 'font-200',
          status: 'unreached',
          width: 240,
          findings: [],
          unreached: ['text did not grow'],
          values: {},
          replay: '',
        },
      ],
      [],
    );
    expect(report.ok).toBe(false);
    expect(report.summary).toEqual({
      cases: 1,
      cells: 4,
      clean: 1,
      broken: 1,
      unreached: 1,
      notApplicable: 1,
      findings: 1,
    });
    expect(formatGallery(report)).toBe(
      [
        'Disaster gallery, seed "s": 1 cases × 4 conditions. 1 clean, 1 broken, 1 unreached, 1 n/a. 1 finding. NOT OK',
        '',
        'case \\ condition  base  long-text  img-404  font-200',
        'button            ✓     ✗1         —        ?',
        '',
        '✓ clean  ✗ broken (count new to this column)  ? unreached, proves nothing  — not applicable',
        '',
        '✗ button × long-text: clipped button.kiln-button: text needs 300×36, has 120×36',
        '    children = "Speichern und schließen"',
        '    replay ?gallery-seed=s&gallery-case=button&gallery-condition=long-text',
        '',
        '? button × font-200: text did not grow. Not counted as a pass.',
      ].join('\n'),
    );

    // A hint keeps its sentences apart, and is no wider than a table is.
    const fields = Array.from({ length: 25 }, (_, i) => `address_line_${i}`);
    const replaced = `The text in ${fields.join(', ')} was replaced.`;
    report.cells[1]!.hint = `add keep: ['fieldName'].\n${replaced}`;
    const printed = formatGallery(report).split('\n');
    const at = printed.indexOf("    hint: add keep: ['fieldName'].");
    const rest = printed.slice(at + 1, printed.indexOf('', at));
    expect(rest.map((line) => line.trim()).join(' ')).toBe(replaced);
    expect(rest.length).toBeGreaterThan(3);
    for (const line of rest) expect(line).toMatch(/^ {10}\S.{0,85}$/);
  });

  test('a text that is in two fields, or in a text slot too, is laid at no one door', () => {
    const List = (props: Record<string, unknown>) => String(props);
    const row = { a: 'Mug', b: 'Mug', c: 'Bowl', d: 'Cup' };
    const plan = (rows: object[], text: string[] = []) =>
      planCell(defineCase(List, { base: { rows, title: 'Cup' }, text, data: ['rows'] }), 'narrow', 's'); // prettier-ignore
    const from = (lists: string[][], ...args: Parameters<typeof plan>) =>
      textFrom(plan(...args), lists);
    expect(from([['mug ']], [row])).toBe(
      'in it: text from rows[].a or rows[].b',
    );
    expect(from([['Mug']], [row, { c: 'Mug' }])).toBe('in it: text from rows');
    expect(from([['Cup']], [row], ['title'])).toBe(
      'in it: text from title or rows[].d',
    );
    // The first list with text of the case decides, also if it is not in a row.
    expect(from([['Mugs'], ['Bowl', 'Mug', 'Cup']], [row])).toBe(
      'in it: text from rows[].c and 2 more',
    );
    expect(from([['Cup'], ['Bowl']], [{ c: 'Bowl' }], ['title'])).toBe(
      undefined,
    );
    expect(from([['Mugs for sale']], [row])).toBe(undefined);
    expect(from([], [row])).toBe(undefined);
  });

  test('what a condition changed in rows with many fields stays one line', () => {
    const wide = Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [`field${i}`, `text ${i}`]),
    );
    const said = (condition: ConditionId, rows: unknown[]) =>
      changesIn(planCell(defineCase((_: any) => null, { base: { rows }, data: ['rows'] }), condition, 's')); // prettier-ignore
    expect(said('pseudo', [wide, wide])).toBe(
      `rows[0]: ${Object.keys(wide).slice(0, 8).join(', ')} = new text; and 4 more`,
    );
    expect(said('null-data', [wide])).toBe(
      `rows[0]: ${Object.keys(wide).slice(0, 8).join(', ')} = null; and 4 more`,
    );
    // A field that only a later row has, rows that are plain text, no change.
    expect(said('null-data', [{ a: 'x' }, { a: 'x', b: 'y' }])).toBe(
      'rows[0]: a = null; rows[1]: b = null',
    );
    expect(said('null-data', ['x', 'y'])).toBe('rows[0] = null');
    expect(said('pseudo', ['x', 'y'])).toBe('rows[0] = new text');
    // What the gallery wrote is quoted, three of them at most.
    expect(said('long-text', [wide])).toMatch(
      /^rows\[0\]: (field\d = "[^"]+"(, |; )){3}and 9 more$/,
    );
    expect(said('rtl', ['x'])).toMatch(/^rows\[0\]: "[^"]+"$/);
    expect(said('narrow', [wide])).toBe(undefined);
  });

  test('a clean report is OK', () => {
    const report = buildReport(
      's',
      [button],
      ['base'],
      [
        {
          case: 'button',
          condition: 'base',
          status: 'clean',
          width: 240,
          findings: [],
          unreached: [],
          values: {},
          replay: '',
        },
      ],
      [],
    );
    expect(report.ok).toBe(true);
    expect(formatGallery(report).split('\n')[0]).toBe(
      'Disaster gallery, seed "s": 1 cases × 1 conditions. 1 clean, 0 broken, 0 unreached, 0 n/a. 0 findings. OK',
    );
  });
});

describe('without a layout engine', () => {
  test('runGallery in jsdom measures nothing and says so instead of passing', async () => {
    const { runGallery } = await import('../src/gallery');
    const report = await runGallery([button], { conditions: ['long-text'] });
    expect(report.ok).toBe(false);
    expect(report.findings).toEqual([]);
    expect(report.summary.unreached).toBe(2);
    expect(report.problems).toEqual([
      'No layout engine: the container has no layout (0 px wide), so nothing was measured: run the gallery in a real browser (Vitest browser mode, Playwright), not jsdom or happy-dom.',
    ]);
  });

  test('<Gallery> opens a cell in jsdom', async () => {
    const { Gallery } = await import('../src/gallery');
    const { render, waitFor } = await import('@testing-library/react');
    const { container, unmount } = render(
      createElement(Gallery, { cases: [button], conditions: ['base'], replayLinks: false }),
    ); // prettier-ignore
    const find = (selector: string) =>
      container.querySelector<HTMLElement>(selector);
    await waitFor(() => expect(find('.rcg-cell.is-unreached')).not.toBeNull());
    find('.rcg-cell')!.click();
    await waitFor(() => expect(find('.rcg-focus .rcg-verdict')).not.toBeNull());
    expect(find('.rcg-problem')!.textContent).toMatch(/^No layout engine/);
    expect(container.querySelectorAll('.rcg-problem')).toHaveLength(1);
    unmount();
  });
});
