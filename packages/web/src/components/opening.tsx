import { useEffect, useState } from 'react';

const KEY = 'evdnt-opening';
/** The whole opening, in milliseconds. The veil is gone after it. */
const LENGTH = 2300;

/** The blocks fall into the shape of the logo, from docs/design/v2/source/Intro.dc.html. */
const BLOCKS: [left: number, top: number, color: string][] = [
  [0, 106, 'var(--p2)'],
  [22, 106, 'var(--p3)'],
  [44, 106, 'var(--p2)'],
  [66, 106, 'var(--p1)'],
  [0, 84.8, 'var(--p3)'],
  [0, 63.6, 'var(--p2)'],
  [0, 42.4, 'var(--p1)'],
  [22, 42.4, 'var(--p2)'],
  [44, 42.4, 'var(--p3)'],
  [0, 21.2, 'var(--p1)'],
  [0, 0, 'var(--p1)'],
  [22, 0, 'var(--p2)'],
  [44, 0, 'var(--p1)'],
  [66, 0, 'var(--sf)'],
];

/**
 * Plays at most once a day, over the app, which loads behind it. Never with reduced motion, and
 * never when the browser keeps no storage, because then it could not remember that it played.
 */
export function shouldPlayOpening(today = new Date().toLocaleDateString('sv')): boolean {
  if (typeof window.matchMedia !== 'function') return false;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  try {
    if (localStorage.getItem(KEY) === today) return false;
    localStorage.setItem(KEY, today);
    return true;
  } catch {
    return false;
  }
}

/** Decided once per page load, so that React drawing twice in development does not decide again. */
let decided: boolean | undefined;

/** Blocks fall into the logo, which flies to its place in the menu. A click or a key skips it. */
export function Opening() {
  const [isPlaying, setIsPlaying] = useState(() => (decided ??= shouldPlayOpening()));

  useEffect(() => {
    if (!isPlaying) return;
    const stop = () => setIsPlaying(false);
    const timer = setTimeout(stop, LENGTH);
    addEventListener('keydown', stop, { once: true });
    return () => {
      clearTimeout(timer);
      removeEventListener('keydown', stop);
    };
  }, [isPlaying]);

  if (!isPlaying) return null;
  return (
    <button type="button" className="evdnt-opening" aria-label="Skip the opening" onClick={() => setIsPlaying(false)}>
      <style>{CSS}</style>
      <span className="pile" aria-hidden>
        {BLOCKS.map(([left, top, color], i) => (
          <span
            key={i}
            className="bk"
            style={{ left, top, background: color, animationDelay: `${(i * 0.045).toFixed(3)}s, 0.98s` }}
          />
        ))}
      </span>
      <span className="lock" aria-hidden>
        <img src="/logo-light.svg" alt="" width={21} height={31} className="dark:hidden" />
        <img src="/logo-dark.svg" alt="" width={21} height={31} className="hidden dark:block" />
        <span>evdnt</span>
      </span>
    </button>
  );
}

// The timings are the design's. The veil covers the app until 1.75 s, then the app shows through.
const CSS = `
.evdnt-opening{position:fixed;inset:0;z-index:100;width:100%;padding:0;border:0;overflow:hidden;container-type:size;background:transparent;color:var(--tx);cursor:default;animation:evdnt-veil .45s 1.75s ease-in-out both}
.evdnt-opening .bk{position:absolute;width:18px;height:18px;border-radius:5px;opacity:0;animation:evdnt-drop .5s cubic-bezier(.2,.9,.25,1.06) both,evdnt-gone .16s ease-out both}
.evdnt-opening .pile{position:absolute;left:calc(50cqw - 42px);top:calc(50cqh - 62px);width:84px;height:124px}
.evdnt-opening .lock{position:absolute;left:20px;top:20px;display:flex;align-items:center;gap:9px;transform-origin:0 0;font-size:18px;line-height:27px;font-weight:650;animation:evdnt-fly 2.2s cubic-bezier(.65,0,.2,1) both}
.evdnt-opening .lock img{width:21px;height:31px;animation:evdnt-show .16s .98s ease-out both}
.evdnt-opening .lock span{animation:evdnt-word .3s 1.1s ease-out both}
@keyframes evdnt-drop{from{transform:translateY(-70cqh)}}
@keyframes evdnt-gone{from{opacity:1}}
@keyframes evdnt-show{from{opacity:0}}
@keyframes evdnt-word{from{opacity:0;transform:translateX(-10px)}}
@keyframes evdnt-veil{from{background:var(--g)}}
@keyframes evdnt-fly{0%,48%{transform:translate(calc(50cqw - 62px),calc(50cqh - 82px)) scale(4)}62%,78%{transform:translate(calc(50cqw - 186px),calc(50cqh - 82px)) scale(4)}100%{transform:none}}
@media (prefers-reduced-motion:reduce){.evdnt-opening{display:none}}
`;
