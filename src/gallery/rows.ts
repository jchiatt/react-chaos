import { fieldsOf, isRows, isTextual, type CellPlan } from './conditions';
import { normalize, snippet } from './detect';
import type { ConditionId } from './types';

// What a finding has to do with the rows of a case, on one line. It says only
// what is certain: which text of theirs is in the element or in the error, or
// what the condition put in them. It does not say that this is to blame. And
// it quotes only what the gallery wrote: rows may be a customer's, and people
// show a report to others.

/** Each field of the rows, and whether the condition changed it. */
function* fields({ case: c, props }: CellPlan) {
  for (const slot of c.data) {
    const rows = props[slot];
    const base = c.base[slot];
    if (!isRows(rows) || !isRows(base)) continue;
    for (const [index, row] of rows.entries()) {
      const before = new Map(fieldsOf(base[index]));
      for (const [key, value] of fieldsOf(row))
        yield {
          slot,
          key,
          value,
          row: `${slot}[${index}]`,
          name: `${slot}[]${key && `.${key}`}`,
          changed: !Object.is(value, before.get(key)),
        };
    }
  }
}

const quote = (text: string, max: number) => JSON.stringify(snippet(text, max));

/** Whether what a condition writes has nothing of the case's own text in it. */
const isInvented = (condition: ConditionId) =>
  condition === 'long-text' ||
  condition === 'unbreakable' ||
  condition === 'rtl';

/**
 * The first text from the rows in the first of `lists` that has any text of
 * the case. If the condition replaced text, only what it wrote counts.
 */
export function textFrom(
  plan: CellPlan,
  lists: string[][],
): string | undefined {
  const textual = isTextual(plan.condition);
  /** Each text, with the slots and the fields it is in: any of them may be the one. */
  const given = new Map<
    string,
    { value: string; slots: Set<string>; names: Set<string>; inRows: boolean }
  >();
  const add = (value: unknown, slot: string, name: string, inRows: boolean) => {
    const text = typeof value === 'string' && normalize(value);
    if (!text) return;
    const known = given.get(text) ?? {
      value: value as string,
      slots: new Set(),
      names: new Set(),
      inRows,
    };
    known.slots.add(slot);
    known.names.add(name);
    known.inRows ||= inRows;
    given.set(text, known);
  };
  for (const slot of [...plan.case.text, ...plan.case.images])
    add(plan.props[slot], slot, slot, false);
  for (const { slot, value, name, changed } of fields(plan))
    if (changed || !textual) add(value, slot, name, true);

  for (const texts of lists) {
    const found = new Set<string>();
    for (const shown of new Set(texts.map(normalize))) {
      // A text that was written here is like no other. One of the case's own,
      // such as "Mug", may be a word of the component's as well.
      const inside = [...given.keys()].filter((text) =>
        textual ? shown.includes(text) : shown === text,
      );
      for (const text of inside)
        if (!inside.some((other) => other !== text && other.includes(text)))
          found.add(text);
    }
    if (!found.size) continue;
    const [first, ...more] = [...found]
      .map((text) => given.get(text)!)
      .filter(({ inRows }) => inRows);
    // What does not fit is the text of another slot, which is in the report.
    if (!first) return undefined;
    const names = [...(first.names.size > 2 ? first.slots : first.names)];
    const from = names.join(' or ');
    return (
      (isInvented(plan.condition)
        ? `in it: ${quote(first.value, 60)} (${from})`
        : `in it: text from ${from}`) +
      (more.length ? ` and ${more.length} more` : '')
    );
  }
  return undefined;
}

/** What the condition changed: each field once, in the first row where it did. */
export function changesIn(plan: CellPlan): string | undefined {
  const invented = isInvented(plan.condition);
  const seen = new Set<string>();
  const rows = new Map<string, string[]>();
  for (const { key, value, row, name, changed } of fields(plan)) {
    if (!changed || seen.has(name)) continue;
    seen.add(name);
    // A row of an API may have many. Their texts take more room than their names.
    if (seen.size > (invented ? 3 : 8)) continue;
    const what = invented
      ? `${key && `${key} = `}${quote(String(value), 28)}`
      : key;
    rows.set(row, [...(rows.get(row) ?? []), what]);
  }
  if (!rows.size) return undefined;
  const became =
    plan.condition === 'null-data' ? ' = null' : invented ? '' : ' = new text';
  const said = [...rows].map(([row, all]) => {
    const what = all.join(', ');
    return `${row}${what && ': '}${what}${became}`;
  });
  const left = seen.size - [...rows.values()].flat().length;
  return said.join('; ') + (left ? `; and ${left} more` : '');
}
