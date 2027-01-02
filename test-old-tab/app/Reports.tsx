import './reports.css';
import { people } from './people';

export default function Reports() {
  return (
    <main className="reports">
      <h1>Reports</h1>
      <p>{people.length} people</p>
    </main>
  );
}
