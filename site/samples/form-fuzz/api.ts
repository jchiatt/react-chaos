export interface MemberRow {
  full_name: string;
  plan_id: string;
  accepted_terms: boolean;
}

export async function saveMember(row: MemberRow) {
  await fetch('/api/members', { method: 'POST', body: JSON.stringify(row) });
}
