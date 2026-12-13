'use client';
// A Link that marks itself while its page is loading; CSS turns that into the top progress bar and a pulse on the link.
import Link, { useLinkStatus } from 'next/link';
import { useRouter } from 'next/navigation';
import { useLayoutEffect, useRef, type ComponentProps, type ReactNode } from 'react';

function Pending() {
  const { pending } = useLinkStatus();
  return pending ? <span className="link-pending" aria-hidden="true" /> : null;
}

export function NavLink({ children, ...props }: ComponentProps<typeof Link>) {
  return <Link {...props}>{children}<Pending /></Link>;
}

/** A week or a month a finger can swipe: drag sideways and it follows, let go past a third of a thumb and the
 *  previous or next one opens, sliding in from the side it came from. Taps inside still work; vertical scrolling is untouched.
 *  `at` names what's shown (the date or month), so a new one can slide in when it arrives. */
export function Swipe({ prev, next, at, className, children }: { prev?: string | null; next?: string | null; at: string; className?: string; children: ReactNode }) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const g = useRef<{ x: number; y: number; on: boolean; dead: boolean; dx: number } | null>(null);
  const going = useRef<0 | 1 | -1>(0); // the way the content left, waiting for the next one
  const swallow = useRef(false);
  const style = (t: string, o: number, ms: number) => {
    const el = box.current;
    if (!el) return;
    el.style.transition = ms ? `transform ${ms}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${ms}ms ease` : 'none';
    el.style.transform = t;
    el.style.opacity = String(o);
  };
  useLayoutEffect(() => {
    const dir = going.current;
    if (!dir) return;
    going.current = 0;
    style(`translateX(${dir * -28}%)`, 0, 0); // the new one starts on the far side
    box.current?.getBoundingClientRect();
    style('none', 1, 380);
  }, [at]);
  if (!prev && !next) return <div className={className}>{children}</div>;
  return (
    <div ref={box} className={`swipe${className ? ` ${className}` : ''}`}
      onPointerDown={(e) => { if (e.pointerType !== 'mouse') g.current = { x: e.clientX, y: e.clientY, on: false, dead: false, dx: 0 }; }}
      onPointerMove={(e) => {
        const s = g.current;
        if (!s || s.dead) return;
        const dx = e.clientX - s.x, dy = e.clientY - s.y;
        if (!s.on) {
          if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { s.dead = true; return; } // a scroll, not a swipe
          if (Math.abs(dx) < 10) return;
          s.on = true;
          box.current?.setPointerCapture(e.pointerId);
          const to = dx < 0 ? next : prev;
          if (to) router.prefetch(to);
        }
        const room = dx < 0 ? next : prev;
        s.dx = room ? dx : dx / 4; // nothing that way: it gives a little and springs back
        style(`translateX(${s.dx}px)`, 1 - Math.min(Math.abs(s.dx) / 600, 0.25), 0);
      }}
      onPointerUp={() => {
        const s = g.current;
        g.current = null;
        if (!s?.on) return;
        swallow.current = true;
        setTimeout(() => { swallow.current = false; }, 80);
        const to = s.dx < 0 ? next : prev;
        if (to && Math.abs(s.dx) > 56) {
          going.current = s.dx < 0 ? 1 : -1;
          style(`translateX(${going.current * -36}%)`, 0.35, 220);
          router.push(to, { scroll: false });
        } else style('none', 1, 320);
      }}
      onPointerCancel={() => { g.current = null; style('none', 1, 320); }}
      onClickCapture={(e) => { if (swallow.current) { e.preventDefault(); e.stopPropagation(); } }}>
      {children}
    </div>
  );
}
