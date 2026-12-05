import type { Metadata } from 'next';
import Link from 'next/link';
import { getClock, requireRole } from '@/lib/session';
import { companyOverview } from '@/lib/data';
import { attLine, isDivision, personLabel } from '@/lib/format';
import { Shell } from '@/components/shell';
import { Avatar, DivisionBadge, Icon, PageHead, Segmented, Stars, rating, withQuery } from '@/components/views';

export const metadata: Metadata = { title: 'People & ratings' };

export default async function PeoplePage({ searchParams }: PageProps<'/people'>) {
  const me = await requireRole('admin', 'superadmin');
  const { today, tz } = await getClock();
  const sp = await searchParams;
  const q = typeof sp.q === 'string' ? sp.q.trim().toLowerCase() : '';
  const div = isDivision(sp.div) ? sp.div : null;
  const ov = await companyOverview(today, div);
  const teamOf = new Map<string, string>();
  for (const t of ov.teams) [...(t.lead ? [t.lead] : []), ...t.members].forEach((p) => teamOf.set(p.id, t.name));
  const people = ov.everyone
    .filter((p) => !q || p.name.toLowerCase().includes(q) || p.username.includes(q) || (teamOf.get(p.id) ?? '').toLowerCase().includes(q))
    .sort((a, b) => (b.avg30 ?? -1) - (a.avg30 ?? -1) || a.name.localeCompare(b.name));

  return (
    <Shell me={me} active="/people">
      <PageHead title="People" sub={q ? <>Results for “{q}” · <Link href="/people">clear</Link></> : `${people.length} people · sorted by 30-day rating`}
        right={<span className="head-chips">
          <Segmented active={div === 'tech' ? 'Tech' : div === 'bd' ? 'BD' : 'All'} items={[
            { label: 'All', href: withQuery('/people', { q }) },
            { label: 'Tech', href: withQuery('/people', { q, div: 'tech' }) },
            { label: 'BD', href: withQuery('/people', { q, div: 'bd' }) },
          ]} />
          <form action="/people" className="pill outline search inline" role="search">
            {div && <input type="hidden" name="div" value={div} />}
            <Icon name="search" size={16} /><input name="q" defaultValue={q} placeholder="Name, username or team" aria-label="Search people" />
          </form>
        </span>} />
      <section className="card span-all">
        {people.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Person</th><th>Division</th><th>Team</th><th>Today</th><th>Tasks today</th><th>30-day rating</th><th aria-label="Open" /></tr></thead>
              <tbody>
                {people.map((p) => (
                  <tr key={p.id}>
                    <td><Link href={`/people/${p.id}`} className="person-cell"><Avatar name={p.name} size={34} src={p.avatar_url} /><span><b>{p.name}</b><span className="muted">{personLabel(p.role, p.division)}</span></span></Link></td>
                    <td><DivisionBadge d={p.division} /></td>
                    <td>{teamOf.get(p.id) ?? <span className="muted">No team</span>}</td>
                    <td className="muted">{attLine(p.attendance, tz)}</td>
                    <td>{p.tasks}{p.tasks > 0 && <span className="muted"> · {p.rated} rated</span>}</td>
                    <td><span className="rating-cell"><b>{rating(p.avg30)}</b><Stars value={p.avg30} size={13} /></span></td>
                    <td><Link href={`/people/${p.id}`} className="circle sm" aria-label={`Open ${p.name}`}><Icon name="arrow" size={15} /></Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="empty">{q ? 'Nobody matches that search.' : 'No people yet.'}</p>}
      </section>
    </Shell>
  );
}
