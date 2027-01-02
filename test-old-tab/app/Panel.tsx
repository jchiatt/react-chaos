import './panel.css';
import { people } from './people';

export default function Panel() {
  return (
    <section role="dialog" aria-label="Invite people">
      {people.join(', ')}
    </section>
  );
}
