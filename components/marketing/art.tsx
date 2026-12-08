/**
 * Illustrations for the public pages.
 *
 * Drawn from the same parts as the product: pastel fills, white cards with a
 * hairline, one dark accent. Colour comes from classes (art.css), never from
 * literals, so every scene follows light and dark, and the tone scenes take
 * whatever course colour the card around them sets (`--tone`, `--tone-shape`,
 * `--tone-ink`). Motion is slow and decorative, and stops for reduced motion.
 */

const SPARK = "M0-10C1.6-1.6 1.6-1.6 10 0 1.6 1.6 1.6 1.6 0 10-1.6 1.6-1.6 1.6-10 0-1.6-1.6-1.6-1.6 0-10Z";

const STAR = (() => {
  const pts: string[] = [];
  for (let i = 0; i < 28; i++) {
    const r = i % 2 === 0 ? 58 : 47;
    const a = (Math.PI * i) / 14;
    pts.push(`${(60 + r * Math.sin(a)).toFixed(1)},${(60 - r * Math.cos(a)).toFixed(1)}`);
  }
  return pts.join(" ");
})();

function Spark({ x, y, s = 1, className }: { x: number; y: number; s?: number; className: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d={SPARK} className={`${className} art-twinkle`} />
    </g>
  );
}

/** Text lines of a document, as rounded bars. */
function Lines({ x, y, widths, gap = 12, h = 6, className = "f-m3" }: { x: number; y: number; widths: number[]; gap?: number; h?: number; className?: string }) {
  return (
    <>
      {widths.map((w, i) => (
        <rect key={i} x={x} y={y + i * gap} width={w} height={h} rx={h / 2} className={className} />
      ))}
    </>
  );
}

/**
 * The hero: what you bring, what it becomes, who teaches it. Documents on the
 * left feed a course card; the tutor answers underneath with a small widget.
 */
export function HeroScene({ className = "" }: { className?: string }) {
  return (
    <svg className={`art ${className}`} viewBox="0 0 600 520" role="img" aria-label="Your documents become a course, taught by a tutor">
      <defs>
        <clipPath id="hero-card-clip">
          <rect x="318" y="112" width="232" height="184" rx="26" />
        </clipPath>
      </defs>

      {/* Ground shapes */}
      <g className="f-lav art-drift-a">
        <circle cx="470" cy="70" r="62" />
        <circle cx="532" cy="132" r="62" />
        <circle cx="470" cy="194" r="62" />
        <circle cx="408" cy="132" r="62" />
        <rect x="408" y="70" width="124" height="124" />
      </g>
      <g transform="translate(-6 330) scale(1.55)" className="art-spin-slow">
        <polygon points={STAR} className="f-peach" stroke="var(--peach)" strokeWidth="6" strokeLinejoin="round" />
      </g>
      <g className="f-mint">
        <rect x="228" y="400" width="30" height="120" rx="15" />
        <rect x="266" y="388" width="30" height="132" rx="15" />
        <rect x="304" y="410" width="30" height="110" rx="15" />
      </g>

      {/* Sources */}
      <g className="art-float-a">
        <rect x="74" y="96" width="150" height="196" rx="18" className="f-surface s-line" transform="rotate(-9 149 194)" />
        <rect x="64" y="108" width="152" height="198" rx="18" className="f-surface s-line" transform="rotate(-4 140 207)" />
        <g className="art-lift">
          <rect x="50" y="124" width="160" height="206" rx="18" className="f-surface s-line" />
          <rect x="68" y="144" width="62" height="20" rx="10" className="f-peach" />
          <text x="99" y="158" textAnchor="middle" className="art-t f-peach-i" fontSize="10.5" fontWeight="600">spec.md</text>
          <Lines x={68} y={180} widths={[118, 96, 124]} />
          <rect x="64" y="212" width="132" height="22" rx="7" className="f-butter" />
          <Lines x={70} y={220} widths={[104]} className="f-butter-i art-o5" />
          <Lines x={68} y={246} widths={[110, 124, 82, 100]} />
          <path d="M186 124h6a18 18 0 0 1 18 18v6l-24-24Z" className="f-m3" />
        </g>
        <g transform="translate(176 300)">
          <rect width="78" height="26" rx="13" className="f-surface s-line" />
          <circle cx="15" cy="13" r="6" className="f-sky-i" />
          <text x="27" y="17" className="art-t f-ink2" fontSize="10.5" fontWeight="500">runbook</text>
        </g>
      </g>

      {/* Flow */}
      <path d="M214 214 C 262 214, 272 176, 316 176" className="s-ink3 art-flow" fill="none" strokeWidth="2" strokeDasharray="3 8" strokeLinecap="round" />
      <circle cx="316" cy="176" r="4" className="f-ink3" />

      {/* Course */}
      <g className="art-float-b">
        <g className="art-lift">
          <rect x="318" y="112" width="232" height="184" rx="26" className="f-sky" />
          <g clipPath="url(#hero-card-clip)" className="f-sky-s">
            {[0, 45, 90, 135].map((d) => (
              <ellipse key={d} cx="540" cy="118" rx="26" ry="64" transform={`rotate(${d} 540 118)`} />
            ))}
          </g>
          <circle cx="352" cy="148" r="20" className="f-surface" />
          <path d="M346 142l-6 6 6 6M358 142l6 6-6 6" className="s-ink" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          <text x="338" y="206" className="art-t f-ink" fontSize="18" fontWeight="600">Row-level</text>
          <text x="338" y="228" className="art-t f-ink" fontSize="18" fontWeight="600">security</text>
          <text x="338" y="256" className="art-t f-ink2" fontSize="10.5">Lesson 3 of 9</text>
          <rect x="338" y="266" width="132" height="6" rx="3" className="f-sky-s" />
          <rect x="338" y="266" width="80" height="6" rx="3" className="f-sky-i art-grow" />
          <text x="530" y="272" textAnchor="end" className="art-t f-sky-i" fontSize="11" fontWeight="600">60%</text>
        </g>
      </g>

      {/* Tutor */}
      <g className="art-float-c">
        <g className="art-lift">
          <rect x="282" y="318" width="282" height="118" rx="22" className="f-surface s-line" />
          <circle cx="310" cy="346" r="15" className="f-ink" />
          <g transform="translate(310 346) scale(0.62)">
            <path d={SPARK} className="f-surface" />
          </g>
          <text x="336" y="344" className="art-t f-ink" fontSize="12" fontWeight="600">Watch which rows vanish</text>
          <Lines x={336} y={354} widths={[190, 150]} h={6} gap={11} />
          <rect x="336" y="386" width="208" height="34" rx="12" className="f-lav" />
          <rect x="350" y="400" width="150" height="6" rx="3" className="f-lav-s" />
          <rect x="350" y="400" width="80" height="6" rx="3" className="f-lav-i art-slide-fill" />
          <circle cx="430" cy="403" r="8" className="f-surface s-lav-i art-slide-knob" strokeWidth="3" />
          <text x="522" y="407" textAnchor="middle" className="art-t f-lav-i" fontSize="10" fontWeight="600">2 roles</text>
        </g>
      </g>

      <Spark x={262} y={84} s={1.1} className="f-butter-i" />
      <Spark x={574} y={300} s={0.8} className="f-rose-i" />
      <Spark x={44} y={104} s={0.7} className="f-lav-i" />
      <circle cx="586" cy="470" r="7" className="f-sky-s" />
      <circle cx="40" cy="300" r="5" className="f-mint-i" />
    </svg>
  );
}

/** Step 1: material dropping into the course. */
export function BringArt() {
  return (
    <svg className="art" viewBox="0 0 300 190" aria-hidden="true">
      <circle cx="248" cy="40" r="34" className="f-tone-s" />
      <path d="M86 70 L128 128 M150 62 L150 124 M212 74 L172 128" className="s-tone-i art-flow art-o4" strokeWidth="2" strokeDasharray="2 7" strokeLinecap="round" fill="none" />
      <g className="art-bob-a">
        <g transform="rotate(-12 86 56)">
          <rect x="62" y="26" width="48" height="60" rx="9" className="f-surface" />
          <Lines x={70} y={38} widths={[30, 24, 32, 20]} h={4} gap={9} className="f-tone-s" />
        </g>
      </g>
      <g className="art-bob-b">
        <rect x="118" y="30" width="64" height="28" rx="14" className="f-surface" />
        <path d="M137 44h-3a5 5 0 0 1 0-10h6M147 34h3a5 5 0 0 1 0 10h-6M136 39h12" className="s-tone-i" fill="none" strokeWidth="2.2" strokeLinecap="round" transform="translate(0 5)" />
        <rect x="158" y="40" width="16" height="4" rx="2" className="f-tone-s" />
      </g>
      <g className="art-bob-c">
        <g transform="rotate(10 212 58)">
          <rect x="190" y="32" width="46" height="56" rx="9" className="f-surface" />
          <rect x="198" y="42" width="22" height="12" rx="4" className="f-tone-i" />
          <Lines x={198} y={62} widths={[28, 22]} h={4} gap={9} className="f-tone-s" />
        </g>
      </g>
      <rect x="62" y="122" width="176" height="52" rx="18" className="f-surface" />
      <rect x="78" y="136" width="144" height="10" rx="5" className="f-tone-s" />
      <rect x="78" y="136" width="96" height="10" rx="5" className="f-tone-i art-grow" />
      <Lines x={78} y={154} widths={[70]} h={5} className="f-m3" />
    </svg>
  );
}

/** Step 2: a goal planned into phases and lessons. */
export function PlanArt() {
  const cols = [62, 150, 238];
  return (
    <svg className="art" viewBox="0 0 300 190" aria-hidden="true">
      <circle cx="40" cy="160" r="30" className="f-tone-s" />
      <path d="M150 46 C150 62, 62 56, 62 76 M150 46 L150 76 M150 46 C150 62, 238 56, 238 76" className="s-tone-i art-o4" strokeWidth="2" fill="none" />
      <rect x="112" y="16" width="76" height="30" rx="15" className="f-tone-i" />
      <text x="150" y="35" textAnchor="middle" className="art-t f-surface" fontSize="11" fontWeight="600">Your goal</text>
      {cols.map((x, c) => (
        <g key={x} className={`art-rise art-d${c}`}>
          <rect x={x - 36} y="76" width="72" height="26" rx="13" className="f-surface" />
          <text x={x} y="93" textAnchor="middle" className="art-t f-ink" fontSize="10" fontWeight="600">{`Part ${c + 1}`}</text>
          {[0, 1, 2].map((r) => {
            const done = c === 0 || (c === 1 && r === 0);
            return (
              <g key={r}>
                <circle cx={x - 24} cy={120 + r * 20} r="6" className={done ? "f-tone-i" : "f-surface"} />
                {done && <path d={`M${x - 27} ${120 + r * 20}l2 2 4-4`} className="s-surface" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />}
                <rect x={x - 12} y={117 + r * 20} width={c === 2 && r === 2 ? 30 : 44} height="6" rx="3" className={done ? "f-tone-s" : "f-surface"} />
              </g>
            );
          })}
        </g>
      ))}
    </svg>
  );
}

/** Step 3: the tutor answering with something to try. */
export function TeachArt() {
  return (
    <svg className="art" viewBox="0 0 300 190" aria-hidden="true">
      <circle cx="262" cy="150" r="36" className="f-tone-s" />
      <g className="art-rise art-d0">
        <rect x="150" y="16" width="124" height="30" rx="15" className="f-ink" />
        <Lines x={166} y={28} widths={[80]} h={6} className="f-ink2" />
      </g>
      <g className="art-rise art-d1">
        <circle cx="36" cy="72" r="13" className="f-ink" />
        <g transform="translate(36 72) scale(0.55)">
          <path d={SPARK} className="f-surface" />
        </g>
        <rect x="56" y="56" width="196" height="116" rx="18" className="f-surface" />
        <Lines x={72} y={70} widths={[150, 112]} h={6} gap={12} />
        <rect x="72" y="98" width="164" height="60" rx="12" className="f-tone" />
        {[0, 1, 2, 3, 4].map((i) => (
          <rect key={i} x={86 + i * 28} y={108} width="16" height="40" rx="5" className={`f-tone-i art-bar art-b${i}`} />
        ))}
      </g>
    </svg>
  );
}

/** Lessons trace back to their sources; nothing else gets in. */
export function GroundedArt() {
  return (
    <svg className="art" viewBox="0 0 320 200" aria-hidden="true">
      <circle cx="300" cy="24" r="42" className="f-tone-s" />
      <rect x="24" y="22" width="150" height="160" rx="18" className="f-surface" />
      <Lines x={42} y={42} widths={[90]} h={9} className="f-ink art-o8" />
      <Lines x={42} y={64} widths={[112, 96]} />
      <rect x="36" y="88" width="124" height="20" rx="6" className="f-tone-s" />
      <Lines x={42} y={95} widths={[100]} className="f-tone-i art-o6" />
      <Lines x={42} y={118} widths={[104, 84]} />
      <rect x="36" y="142" width="110" height="20" rx="6" className="f-tone-s" />
      <Lines x={42} y={149} widths={[86]} className="f-tone-i art-o6" />
      <path d="M160 98 C 196 98, 196 64, 224 64 M146 152 C 196 152, 196 128, 224 128" className="s-tone-i art-flow" strokeWidth="2" strokeDasharray="3 6" fill="none" strokeLinecap="round" />
      {[52, 116].map((y, i) => (
        <g key={y} className={`art-rise art-d${i}`}>
          <rect x="224" y={y} width="76" height="26" rx="13" className="f-surface" />
          <rect x="236" y={y + 7} width="10" height="12" rx="2.5" className="f-tone-i" />
          <rect x="252" y={y + 10} width="36" height="5" rx="2.5" className="f-m3" />
        </g>
      ))}
      <g transform="translate(262 168)">
        <circle r="18" className="f-tone-i" />
        <rect x="-7" y="-2" width="14" height="11" rx="3" className="f-surface" />
        <path d="M-4.5-2v-3a4.5 4.5 0 0 1 9 0v3" className="s-surface" strokeWidth="2.2" fill="none" />
      </g>
    </svg>
  );
}

/** A widget written for one misunderstanding: drag the point, see the curve. */
export function WidgetArt() {
  return (
    <svg className="art" viewBox="0 0 320 200" aria-hidden="true">
      <circle cx="24" cy="176" r="40" className="f-tone-s" />
      <rect x="34" y="20" width="252" height="160" rx="20" className="f-surface" />
      <rect x="52" y="36" width="120" height="24" rx="9" className="f-tone" />
      <rect x="55" y="39" width="58" height="18" rx="7" className="f-surface" />
      <Lines x={64} y={45} widths={[40]} h={6} className="f-ink art-o7" />
      <Lines x={124} y={45} widths={[38]} h={6} className="f-tone-i art-o5" />
      <path d="M52 154 H268" className="s-m3" strokeWidth="1.5" />
      <path d="M56 150 C 110 150, 120 74, 168 82 S 236 136, 264 92" className="s-tone-i" strokeWidth="3" fill="none" strokeLinecap="round" />
      <path d="M56 150 C 110 150, 120 74, 168 82 S 236 136, 264 92 V154 H56Z" className="f-tone art-o7" />
      <circle cx="168" cy="82" r="8" className="f-surface s-tone-i art-along" strokeWidth="3" />
      <text x="268" y="44" textAnchor="end" className="art-t f-tone-i" fontSize="11" fontWeight="600">drag me</text>
    </svg>
  );
}

/** Exercises run inside a wall, against real tests. */
export function SandboxArt() {
  return (
    <svg className="art" viewBox="0 0 320 200" aria-hidden="true">
      <circle cx="296" cy="176" r="44" className="f-tone-s" />
      <rect x="30" y="18" width="232" height="164" rx="26" className="s-tone-i art-flow-slow" strokeWidth="2" strokeDasharray="6 7" fill="none" />
      <rect x="48" y="36" width="196" height="128" rx="18" className="f-ink" />
      <circle cx="64" cy="52" r="4" className="f-ink2" />
      <circle cx="78" cy="52" r="4" className="f-ink2" />
      <circle cx="92" cy="52" r="4" className="f-ink2" />
      {[0, 1, 2, 3].map((i) => (
        <g key={i} className={`art-rise art-d${i}`}>
          <circle cx="70" cy={78 + i * 20} r="6" className="f-mint-i" />
          <path d={`M67 ${78 + i * 20}l2 2 4-4`} className="s-ink" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="84" y={75 + i * 20} width={[110, 86, 124, 70][i]} height="6" rx="3" className="f-ink2" />
        </g>
      ))}
      <g transform="translate(250 40)">
        <path d="M0-24 L20-16 V2 C20 16, 10 24, 0 28 C-10 24, -20 16, -20 2 V-16Z" className="f-tone-i" />
        <path d="M-7 2l5 5 10-11" className="s-surface" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

/** Frozen versions; a session stays on the one it started with. */
export function VersionArt() {
  const cards = [
    { x: 40, y: 92, v: "v1.0" },
    { x: 96, y: 62, v: "v1.1", pinned: true },
    { x: 152, y: 32, v: "v1.2" },
  ];
  return (
    <svg className="art" viewBox="0 0 320 200" aria-hidden="true">
      <circle cx="40" cy="40" r="34" className="f-tone-s" />
      {cards.map((c) => (
        <g key={c.v}>
          <rect x={c.x} y={c.y} width="128" height="96" rx="16" className={c.pinned ? "f-surface s-tone-i art-lift" : "f-surface"} strokeWidth={c.pinned ? 2 : 0} />
          <rect x={c.x + 14} y={c.y + 14} width="40" height="18" rx="9" className={c.pinned ? "f-tone-i" : "f-tone-s"} />
          <text x={c.x + 34} y={c.y + 27} textAnchor="middle" className={`art-t ${c.pinned ? "f-surface" : "f-tone-i"}`} fontSize="10" fontWeight="600">{c.v}</text>
          <Lines x={c.x + 14} y={c.y + 46} widths={[96, 78, 88]} h={6} gap={13} />
        </g>
      ))}
      <g className="art-bob-a">
        <path d="M160 150 C160 140, 176 140, 176 150 C176 160, 168 166, 168 174 C168 166, 160 160, 160 150Z" className="f-tone-i" transform="translate(-8 -14)" />
        <circle cx="160" cy="135" r="3.4" className="f-surface" />
      </g>
      <rect x="182" y="150" width="100" height="26" rx="13" className="f-ink" />
      <text x="232" y="167" textAnchor="middle" className="art-t f-surface" fontSize="10.5" fontWeight="600">your session</text>
    </svg>
  );
}
