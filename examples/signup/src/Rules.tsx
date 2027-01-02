import { useEffect, useRef } from 'react';

/** Few people read them, so the page loads this file only when somebody asks. */
export default function Rules({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current!.showModal(), []);
  return (
    <dialog
      ref={dialog}
      className="rules"
      aria-labelledby="rules-heading"
      onClose={onClose}
    >
      <h2 id="rules-heading">Club rules</h2>
      <ol>
        <li>Wipe your wheel and your table before you go.</li>
        <li>Write your name under every pot, or it joins the studio’s own.</li>
        <li>Only the kiln keeper opens the kiln.</li>
      </ol>
      <form method="dialog">
        <button className="button primary">Close</button>
      </form>
    </dialog>
  );
}
