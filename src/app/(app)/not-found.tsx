import Link from 'next/link';
import { Icon } from '@/components/views';

// A person or sprint that doesn't exist (or isn't yours to see), inside the frame.
export default function AppNotFound() {
  return (
    <>
      <div className="head"><h1>Not found</h1></div>
      <section className="card state-card">
        <span className="state-icon"><Icon name="search" size={22} /></span>
        <p className="muted">This page doesn’t exist, or you don’t have access to it.</p>
        <div className="state-actions"><Link className="btn dark" href="/"><Icon name="left" size={16} />Go to home</Link></div>
      </section>
    </>
  );
}
