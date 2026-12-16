export type WorkOwner = { id: string; name: string; lead: boolean };
type AssignedModule = { name: string; owner: { id: string } | null; progress: number; status: string };
export const isPhase = (name: string) => /^Phase\s+\d+\s*[-–:]/i.test(name);

/** Keep phase containers and team-assigned project tasks; exclude the lead's personal assignments. */
export function assignedProjectModules<T extends AssignedModule>(modules: T[], owners: WorkOwner[]): T[] {
  const allowed = new Set(owners.filter((o) => !o.lead).map((o) => o.id));
  return modules.flatMap((m) => {
    if (m.owner && allowed.has(m.owner.id)) return [m];
    return isPhase(m.name) ? [{ ...m, owner: null, progress: 0, status: 'planned' }] : [];
  });
}
