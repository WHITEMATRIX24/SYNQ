import Link from 'next/link';

export function ProjectWorkspaces({ projects }: { projects: { id: number; name: string }[] }) {
  if (!projects.length) return null;
  return <section className="card span-all">
    <div className="card-head"><h2>Team projects</h2><span className="muted">Assignments and work updates</span></div>
    <ul className="proj-list">{projects.map((project) => <li key={project.id}>
      <Link className="proj-name proj-link" href={`/projects/${project.id}`}><b>{project.name}</b><span>Open tasks and record work</span></Link>
    </li>)}</ul>
  </section>;
}
