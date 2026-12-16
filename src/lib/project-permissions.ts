type Person = { id: string; role: string; active: boolean; team_id: number | null };
type Team = { id: number; lead_id: string | null };

export function canRecordTeamWork(person: Person, team: Team | null, projectLeads: string[]) {
  return person.active && ['employee', 'intern'].includes(person.role) && !!team && person.team_id === team.id && !!team.lead_id && projectLeads.includes(team.lead_id);
}

export function canAssignTeamTask(actor: Person, owner: Person, team: Team | null) {
  if (!actor.active || !owner.active) return false;
  if (actor.role === 'admin' || actor.role === 'superadmin') return owner.role !== 'superadmin';
  return actor.role === 'lead' && (actor.id === owner.id || (!!team && team.lead_id === actor.id && owner.team_id === team.id && ['employee', 'intern'].includes(owner.role)));
}
