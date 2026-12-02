import { useKilnMode } from './mode';

export interface ToastProps {
  message: string;
  action: string;
  onAction?: () => void;
  onDismiss?: () => void;
}

/**
 * Planted bug: the action button is absolutely positioned over a fixed
 * right padding sized for "Undo". A longer label (a translation, an emoji,
 * pseudo-locale brackets) is wider than the padding and lands on the message. Fix: a flex row, so
 * the message makes room for the action whatever its width.
 */
export function Toast({ message, action, onAction, onDismiss }: ToastProps) {
  const mode = useKilnMode();
  return (
    <div className={`kiln-toast is-${mode}`} role="status">
      <p className="kiln-toast__message">{message}</p>
      {action && (
        <button type="button" className="kiln-toast__action" onClick={onAction}>
          {action}
        </button>
      )}
      <button
        type="button"
        className="kiln-toast__dismiss"
        aria-label="Dismiss"
        onClick={onDismiss}
      >
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
          <path
            d="M3 3l10 10M13 3L3 13"
            stroke="currentColor"
            strokeWidth="2"
          />
        </svg>
      </button>
    </div>
  );
}
