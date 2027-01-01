// The gallery's own look. Only its chrome is styled: cells inherit the page's
// fonts and colors, so components render as they would in the app.
// Override any --rcg-* variable on `.rcg` to theme it.
export const GALLERY_CSS = `
.rcg {
  --rcg-ink: #2a2420;
  --rcg-muted: #7d7168;
  --rcg-line: #e7ddd1;
  --rcg-paper: #fffdf9;
  --rcg-wash: #f6f1ea;
  --rcg-bad: #d43d2f;
  --rcg-bad-wash: #fdecea;
  --rcg-ok: #3f8f62;
  --rcg-warn: #b7791f;
  --rcg-ui: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif;
  --rcg-mono: ui-monospace, SFMono-Regular, Menlo, monospace;
  position: relative;
}
.rcg :where(.rcg-head, .rcg-progress, .rcg-problem, .rcg-case, .rcg-cell-label, .rcg-badge, .rcg-chip, .rcg-na, .rcg-list, .rcg-focus-head, .rcg-focus-side) {
  font-family: var(--rcg-ui);
  color: var(--rcg-ink);
  line-height: 1.4;
  direction: ltr;
}
.rcg code { font-family: var(--rcg-mono); font-size: 0.92em; }
.rcg-head { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; margin-bottom: 12px; flex-wrap: wrap; }
.rcg-title { font-size: 18px; font-weight: 650; letter-spacing: -0.01em; }
.rcg-meta { font-size: 13px; color: var(--rcg-muted); margin-top: 2px; }
.rcg-actions { display: flex; gap: 8px; align-items: center; }
.rcg-verdict { display: inline-block; font: 600 13px/1 var(--rcg-ui); padding: 8px 12px; border-radius: 999px; background: var(--rcg-wash); color: var(--rcg-muted); white-space: nowrap; }
.rcg-verdict.is-bad { background: var(--rcg-bad); color: #fff; }
.rcg-verdict.is-ok { background: var(--rcg-ok); color: #fff; }
.rcg-button { font: 600 13px/1 var(--rcg-ui); padding: 8px 12px; border-radius: 999px; border: 1px solid var(--rcg-line); background: var(--rcg-paper); color: var(--rcg-ink); cursor: pointer; }
.rcg-button:hover { border-color: var(--rcg-muted); }
.rcg-progress { height: 3px; background: var(--rcg-line); border-radius: 3px; overflow: hidden; margin-bottom: 12px; }
.rcg-progress > span { display: block; height: 100%; background: var(--rcg-bad); transition: width 120ms ease; }
.rcg-problem { font-size: 13px; color: var(--rcg-bad); background: var(--rcg-bad-wash); padding: 8px 12px; border-radius: 8px; margin-bottom: 8px; }
.rcg-scroll { overflow-x: auto; border: 1px solid var(--rcg-line); border-radius: 14px; background: var(--rcg-paper); }
/* While cells are measured nothing around them may clip them, or axe would call their edges obscured. */
.rcg.is-running .rcg-scroll { overflow: visible; }
.rcg-row { display: flex; align-items: stretch; width: max-content; min-width: 100%; border-bottom: 1px solid var(--rcg-line); }
.rcg-row:last-child { border-bottom: 0; }
.rcg-case { position: sticky; left: 0; z-index: 3; flex: none; width: 150px; box-sizing: border-box; background: var(--rcg-paper); padding: 16px 14px; border-right: 1px solid var(--rcg-line); }
.rcg-case-name { font-size: 14px; font-weight: 650; }
.rcg-case-count { font-size: 12px; color: var(--rcg-muted); margin-top: 2px; }
.rcg-case-count.is-bad { color: var(--rcg-bad); font-weight: 600; }
.rcg-cell { position: relative; flex: none; box-sizing: border-box; padding: 46px 18px 36px; border-right: 1px solid var(--rcg-line); cursor: zoom-in; outline: none; }
/* Cells are clipped only once checked: clipping a cell while it is measured would change what it measures. */
.rcg-cell.is-clean, .rcg-cell.is-broken, .rcg-cell.is-unreached { overflow: hidden; max-height: 300px; }
.rcg-cell.is-na { cursor: default; background: repeating-linear-gradient(135deg, transparent 0 6px, rgba(42, 36, 32, 0.025) 6px 12px); }
.rcg-cell.is-broken { background: linear-gradient(var(--rcg-bad), var(--rcg-bad)) top / 100% 3px no-repeat; }
.rcg-cell:hover:not(.is-na) { background-color: #fcf8f2; }
.rcg-cell:focus-visible, .rcg-cell.is-focused { box-shadow: inset 0 0 0 2px var(--rcg-ink); }
.rcg-cell-label { position: absolute; left: 18px; top: 12px; font: 600 10px/1 var(--rcg-mono); text-transform: uppercase; letter-spacing: 0.06em; color: var(--rcg-muted); white-space: nowrap; direction: ltr; }
.rcg-cell.is-broken .rcg-cell-label { color: var(--rcg-bad); }
.rcg-stage { position: relative; outline: 1px dashed #cdbfb0; outline-offset: 0; }
.rcg-host { position: relative; }
.rcg-na { font: 12px var(--rcg-mono); color: #b9ad9f; min-width: 52px; padding-top: 4px; }
.rcg-badge { position: absolute; right: 8px; bottom: 8px; font: 600 11px/1 var(--rcg-ui); padding: 4px 7px; border-radius: 999px; background: var(--rcg-wash); color: var(--rcg-muted); white-space: nowrap; }
.rcg-badge.is-bad { background: var(--rcg-bad); color: #fff; }
.rcg-badge.is-ok { background: #e3f1e8; color: var(--rcg-ok); }
.rcg-badge.is-unreached { background: #fbf0dc; color: var(--rcg-warn); }
.rcg-overlays { position: absolute; inset: 0; pointer-events: none; z-index: 1; }
.rcg-box { position: absolute; border: 2px solid var(--rcg-bad); border-radius: 4px; background: rgba(212, 61, 47, 0.08); }
.rcg-box.is-base { border-style: dashed; border-color: rgba(212, 61, 47, 0.55); background: none; }
.rcg-box.is-highlight { animation: rcg-pulse 0.9s ease-in-out infinite alternate; z-index: 2; }
@keyframes rcg-pulse { from { box-shadow: 0 0 0 0 rgba(212, 61, 47, 0.5); } to { box-shadow: 0 0 0 6px rgba(212, 61, 47, 0.15); } }
.rcg-chip { position: absolute; left: -2px; bottom: 100%; margin-bottom: 1px; font: 600 10px/1 var(--rcg-ui); padding: 3px 5px; border-radius: 4px 4px 4px 0; background: var(--rcg-bad); color: #fff; white-space: nowrap; }
.rcg-box.is-base .rcg-chip { background: rgba(212, 61, 47, 0.55); }
.rcg-list { margin-top: 20px; }
.rcg-list h3 { font-size: 15px; margin: 0 0 8px; }
.rcg-list ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
.rcg-list button, .rcg-focus-findings button { all: unset; box-sizing: border-box; display: block; width: 100%; cursor: pointer; padding: 8px 10px; border-radius: 8px; font-size: 13px; }
.rcg-list button:hover, .rcg-focus-findings button:hover, .rcg-focus-findings button.is-active { background: var(--rcg-wash); }
.rcg-list button:focus-visible, .rcg-focus-findings button:focus-visible { outline: 2px solid var(--rcg-ink); }
.rcg-kind { display: inline-block; font: 700 10px/1 var(--rcg-mono); text-transform: uppercase; letter-spacing: 0.04em; padding: 4px 6px; border-radius: 4px; background: var(--rcg-bad-wash); color: var(--rcg-bad); margin-right: 8px; }
.rcg-kind.is-unreached { background: #fbf0dc; color: var(--rcg-warn); }
.rcg-under { color: var(--rcg-muted); font-weight: 400; }
.rcg-detail { display: block; color: var(--rcg-muted); margin-top: 3px; overflow-wrap: anywhere; }
.rcg-rows { display: block; margin-top: 3px; overflow-wrap: anywhere; }
.rcg-focus { background: var(--rcg-paper); border-radius: 16px; box-shadow: 0 1px 2px rgba(42, 36, 32, 0.08), 0 12px 36px rgba(42, 36, 32, 0.14); padding: 20px 22px; margin-bottom: 16px; scroll-margin: 16px; }
.rcg-focus-head { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; margin-bottom: 16px; }
.rcg-focus-body { display: flex; gap: 28px; align-items: flex-start; flex-wrap: wrap; }
.rcg-focus-stage-wrap { background: linear-gradient(var(--rcg-wash), var(--rcg-wash)) no-repeat; border-radius: 12px; }
.rcg-focus-stage-wrap.is-scrolling { max-width: 100%; overflow: auto; }
.rcg-focus-room { width: max-content; }
.rcg-focus-room > .rcg-stage { pointer-events: auto; }
.rcg-focus-side { min-width: min(280px, 100%); flex: 1; font-size: 13px; }
.rcg-focus-findings { list-style: none; padding: 0; margin: 12px 0; display: grid; gap: 2px; }
.rcg-values { margin: 12px 0; display: grid; gap: 6px; }
.rcg-values > div { display: grid; grid-template-columns: 90px 1fr; gap: 8px; }
.rcg-values dt { font-family: var(--rcg-mono); color: var(--rcg-muted); }
.rcg-values dd { margin: 0; overflow-wrap: anywhere; }
.rcg-error { font: 11px/1.4 var(--rcg-mono); background: var(--rcg-bad-wash); color: #9f2a1f; padding: 10px; border-radius: 8px; max-height: 160px; overflow: auto; white-space: pre-wrap; }
.rcg-replay { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; color: var(--rcg-muted); margin-top: 12px; }
.rcg-replay code { overflow-wrap: anywhere; }
`;
