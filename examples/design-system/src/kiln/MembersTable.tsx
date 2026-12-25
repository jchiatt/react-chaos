import { useKilnMode } from './mode';

export interface Member {
  id: number;
  name: string;
  email: string;
  role: string;
}

export interface MembersTableProps {
  caption: string;
  rows: Member[];
}

/**
 * Planted bug: the email column never wraps and the table has no scroll
 * wrapper, so on a phone a long address pushes the table out of its column.
 * Fix: let addresses break anywhere, inside a horizontally scrolling wrapper.
 */
export function MembersTable({ caption, rows }: MembersTableProps) {
  const mode = useKilnMode();
  const table = (
    <table className={`kiln-table is-${mode}`}>
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Name</th>
          <th scope="col">Email</th>
          <th scope="col">Role</th>
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 && mode === 'fixed' ? (
          <tr>
            <td colSpan={3} className="kiln-table__empty">
              No members yet.
            </td>
          </tr>
        ) : (
          rows.map((row) => (
            <tr key={row.id}>
              <td>{row.name}</td>
              <td className="kiln-table__email">{row.email}</td>
              <td>{row.role}</td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
  return mode === 'fixed' ? (
    <div className="kiln-table-scroll">{table}</div>
  ) : (
    table
  );
}
