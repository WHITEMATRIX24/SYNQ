// Shown at once while a page's data loads: the frame stays, the content area shows the page's shape.
export default function Loading() {
  const card = (k: number, lines = 2) => (
    <section key={k} className="card skel-card" aria-hidden="true">
      <span className="skel skel-line short" />
      <span className="skel skel-num" />
      {Array.from({ length: lines }, (_, i) => <span key={i} className={`skel skel-line${i % 2 ? ' mid' : ''}`} />)}
    </section>
  );
  return (
    <>
      <div className="head skel-head" aria-hidden="true">
        <span className="skel skel-title" />
        <div className="head-row"><span className="skel skel-chip" /><span className="skel skel-chip" /><span className="skel skel-chip" /></div>
      </div>
      <div className="grid3">{[0, 1, 2].map((k) => card(k))}</div>
      <section className="card skel-card skel-tall" aria-hidden="true">
        <span className="skel skel-line short" />
        {[0, 1, 2, 3].map((i) => <span key={i} className={`skel skel-row${i % 2 ? ' mid' : ''}`} />)}
      </section>
      <p className="sr-only" role="status">Loading…</p>
    </>
  );
}
