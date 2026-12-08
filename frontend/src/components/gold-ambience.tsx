/**
 * The gold atmosphere behind the sign-in card: corner light streaks and a
 * field of drifting gold motes.
 *
 * Positions come from a seeded generator run ONCE at module load, not from
 * Math.random() during render. Random values per render would differ between
 * the server-rendered HTML and the client hydration pass, and React would
 * throw a hydration mismatch on every load.
 *
 * Purely decorative, so the whole thing is aria-hidden.
 */

type Mote = {
  left: number;
  top: number;
  size: number;
  opacity: number;
  delay: number;
  duration: number;
};

/** Mulberry32 - small, fast, and deterministic for a fixed seed. */
function seeded(seed: number) {
  return function next() {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MOTES: Mote[] = (() => {
  const rand = seeded(20260830);
  return Array.from({ length: 46 }, () => ({
    left: Math.round(rand() * 1000) / 10,
    top: Math.round(rand() * 1000) / 10,
    size: Math.round((1 + rand() * 2.4) * 10) / 10,
    opacity: Math.round((0.18 + rand() * 0.55) * 100) / 100,
    delay: Math.round(rand() * 60) / 10,
    duration: Math.round((3.5 + rand() * 4.5) * 10) / 10,
  }));
})();

export function GoldAmbience() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Angled light spilling in from the top-left and bottom-left corners. */}
      <div
        className="absolute -top-1/3 -left-1/4 h-[85vh] w-[55vw] rotate-[24deg]"
        style={{
          background:
            "linear-gradient(105deg, rgba(212,175,55,0.16) 0%, rgba(212,175,55,0.05) 38%, rgba(212,175,55,0) 68%)",
          filter: "blur(46px)",
        }}
      />
      <div
        className="absolute -bottom-1/3 -left-1/5 h-[70vh] w-[42vw] -rotate-[18deg]"
        style={{
          background:
            "linear-gradient(75deg, rgba(212,175,55,0.13) 0%, rgba(212,175,55,0) 62%)",
          filter: "blur(52px)",
        }}
      />
      <div
        className="absolute -top-1/4 -right-1/4 h-[60vh] w-[38vw] rotate-[12deg]"
        style={{
          background:
            "linear-gradient(255deg, rgba(212,175,55,0.10) 0%, rgba(212,175,55,0) 60%)",
          filter: "blur(58px)",
        }}
      />

      {/* Warm pool centred behind the card. */}
      <div
        className="absolute top-1/2 left-1/2 h-[46rem] w-[46rem] -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{
          background:
            "radial-gradient(circle, rgba(212,175,55,0.13) 0%, rgba(212,175,55,0.04) 42%, rgba(212,175,55,0) 70%)",
        }}
      />

      {/* Gold motes. */}
      {MOTES.map((mote, i) => (
        <span
          key={i}
          className="absolute rounded-full bg-gold"
          style={{
            left: `${mote.left}%`,
            top: `${mote.top}%`,
            width: `${mote.size}px`,
            height: `${mote.size}px`,
            opacity: mote.opacity,
            boxShadow: `0 0 ${mote.size * 3}px rgba(212,175,55,0.55)`,
            animation: `vy-twinkle ${mote.duration}s ease-in-out ${mote.delay}s infinite`,
          }}
        />
      ))}
    </div>
  );
}
