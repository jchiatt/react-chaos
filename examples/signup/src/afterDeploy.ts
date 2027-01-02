export const RELOADED = 'reloaded-after-deploy';
const DRAFT = 'signup-draft';

const signup = () => document.querySelector<HTMLFormElement>('form.signup')!;

// #region mend
/**
 * Loads code that is not in the page yet. If its file is gone, there is a new
 * version: keeps what was typed, and loads the page again, once.
 */
export async function afterDeploy<T>(load: () => Promise<T>): Promise<T> {
  try {
    const loaded = await load();
    sessionStorage.removeItem(RELOADED);
    return loaded;
  } catch (error) {
    // The page that came back misses the file too. Loading it again and again
    // would not help, so an error boundary says what is wrong.
    if (sessionStorage.getItem(RELOADED)) throw error;
    sessionStorage.setItem(RELOADED, 'yes');
    sessionStorage.setItem(DRAFT, JSON.stringify([...new FormData(signup())]));
    window.location.reload();
    return new Promise(() => {}); // The page is about to go.
  }
}

// #endregion mend

/**
 * Puts back what was typed before that reload. This form leaves its values to
 * the browser. One that keeps them in React state has to restore that state:
 * what is written into its fields here would be gone with the next render.
 */
export function restoreDraft() {
  const draft = sessionStorage.getItem(DRAFT);
  if (!draft) return;
  sessionStorage.removeItem(DRAFT);
  for (const [name, value] of JSON.parse(draft) as [string, string][]) {
    const field = signup().querySelector<HTMLInputElement>(`[name="${name}"]`);
    if (field) field.value = value; // The new version may not have it.
  }
}
