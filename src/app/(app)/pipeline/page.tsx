import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getClock, homeFor, requireRole } from '@/lib/session';
import { pipeline } from '@/lib/data';
import { isBd } from '@/lib/format';
import { PipelineGlance } from '@/components/biz';
import { NewDealButton, PipelineBoard } from '@/components/pipeline-ui';
import { PageHead } from '@/components/views';

export const metadata: Metadata = { title: 'Pipeline' };

/** The Business Development pipeline: BD members, BD leads, the CEO and the super admin. */
export default async function PipelinePage() {
  const me = await requireRole('superadmin', 'admin', 'lead', 'employee', 'intern');
  const boss = me.role === 'admin' || me.role === 'superadmin';
  if (!boss && !isBd(me)) redirect(homeFor(me.role));
  const { today, tz } = await getClock();
  const data = await pipeline(today);
  const viewer = { id: me.id, all: boss || me.role === 'lead', boss };
  if (!data) return (
    <>
      <PageHead title="Pipeline" sub="Not set up yet" />
      <section className="card empty-card span-all">
        <h2>The pipeline is almost ready</h2>
        <p className="muted">Run <code>supabase/migrations/20261215000000_bd_pipeline.sql</code> once in the Supabase SQL editor, then reload this page.</p>
      </section>
    </>
  );
  return (
    <>
      <PageHead title="Pipeline" sub="Every deal from first call to signed" right={<span className="head-chips"><NewDealButton data={data} today={today} tz={tz} viewer={viewer} /></span>} />
      <PipelineGlance stats={data.stats} />
      <section className="card span-all board-card">
        <PipelineBoard data={data} today={today} tz={tz} viewer={viewer} />
      </section>
    </>
  );
}
