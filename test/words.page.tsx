/**
 * A page with everything that decides what its words are, and what
 * `formatWords` prints of it. `words.test.tsx` runs it in jsdom and
 * `browser/words.browser.tsx` in Chromium: the text has to be the same.
 */
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { SteadyState } from '../src';
import { formatWords, runBadResponses } from '../src/experiment';

const STYLE = `
  .row { display: flex; text-transform: uppercase; }
  .row span { display: block; }
  p { display: inline; }
`;

function Words({ bad }: { bad: boolean }): ReactElement {
  const name = bad ? 'undefined' : 'Ada';
  return (
    <>
      <style>{STYLE}</style>
      <header>
        Kiln
        <nav>
          <a href="#shop">Shop</a>
          <a href="#account">{name}</a>
        </nav>
      </header>
      <SteadyState id="lines">
        <h2>Your orders</h2>
        <div className="row">
          <span>Lamp</span>
          <span>{name}</span>
        </div>
        <p>
          Hello, <b>{name}</b>! Your <i>l</i>amp
          <br />
          is {'\u2067'}here{'\u2069\u200b'}, {name}.
        </p>
        <p>12{'\u202f'}000 €</p>
        <table>
          <tbody>
            <tr>
              <td>Total</td>
              <td>{name}</td>
            </tr>
          </tbody>
        </table>
      </SteadyState>
      <SteadyState id="hidden">
        <p>Seen {name}</p>
        <p hidden>hidden {name}</p>
        <p style={{ display: 'none' }}>none {name}</p>
        <p style={{ visibility: 'hidden' }}>
          invisible {name}{' '}
          <b style={{ visibility: 'visible' }}>visible again {name}</b>
        </p>
        <template>{name}</template>
        <dialog>closed {name}</dialog>
        <dialog open>open {name}</dialog>
        <details>
          <summary>Details of {name}</summary>
          <p>Error: {name}</p>
        </details>
        <canvas>{name}</canvas>
        <svg>
          <title>{name}</title>
          <text>Chart of {name}</text>
        </svg>
      </SteadyState>
      <SteadyState id="fields">
        <img src="data:," alt={name} />
        <img src="data:," alt="" />
        <span role="img" aria-label={`Avatar of ${name}`} />
        <button aria-label="Close">
          <svg>
            <path d="M0 0h1" />
          </svg>
        </button>
        <button>Write to {name}</button>
        <label>
          Name <input defaultValue={name} />
        </label>
        <input placeholder={`Search ${name}`} />
        <input
          type="password"
          defaultValue={`secret of ${name}`}
          placeholder={`Password of ${name}`}
        />
        <input type="checkbox" value={name} />
        <input type="submit" value={`Save ${name}`} />
        <textarea defaultValue={`Dear ${name}`} />
        <select defaultValue="b">
          <option value="a">Not chosen</option>
          <option value="b">{name}</option>
        </select>
      </SteadyState>
      <SteadyState id="outer">
        <h2>Outer {name}</h2>
        <SteadyState id="inner">Inner {name}</SteadyState>
      </SteadyState>
      {bad && createPortal(<p role="status">Could not load</p>, document.body)}
      <footer>© Kiln</footer>
    </>
  );
}

let answer: (() => boolean) | undefined;

function Page(): ReactNode {
  const [bad, setBad] = useState<boolean>();
  useEffect(() => {
    void Promise.resolve().then(() => setBad(answer?.() ?? false));
  }, []);
  return bad === undefined ? 'Loading' : <Words bad={bad} />;
}

export async function printed(): Promise<string> {
  const report = await runBadResponses(<Page />, {
    mount: (element) => {
      const root = createRoot(
        document.body.appendChild(document.createElement('div')),
      );
      root.render(element);
      return () => root.unmount();
    },
    ready: async () => {
      while (!document.querySelector('footer')) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    },
    responses: {
      'name is missing': (served) => {
        answer = () => served(true);
      },
    },
    reset: () => {
      answer = undefined;
    },
  });
  return formatWords(report);
}

export const EXPECTED = `
name is missing
  lines: "Your orders / Lamp undefined / Hello, undefined! Your lamp / is here, undefined. / 12 000 € / Total undefined"
  hidden: "Seen undefined / visible again undefined / open undefined / Details of undefined / Chart of undefined"
  fields: "[image: undefined] [image: Avatar of undefined] Write to undefined Name undefined Search undefined Save undefined Dear undefined undefined"
  outer: "Outer undefined"
  inner: "Inner undefined"
  the rest of the page: "Kiln / Shop undefined / © Kiln / Could not load"
`;
