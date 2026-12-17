// A small landscape for the player, with the observatory above the treeline.
export function Dawn() {
  return (
    <svg className="dawn" viewBox="0 0 490 184" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
      <defs>
        <linearGradient id="sky" x1=".3" x2=".74" y2="1">
          <stop stopColor="#152855" />
          <stop offset=".41" stopColor="#38589b" />
          <stop offset=".68" stopColor="#8794cc" />
          <stop offset=".86" stopColor="#f3aa93" />
          <stop offset="1" stopColor="#f9c897" />
        </linearGradient>
        <linearGradient id="edge">
          <stop stopColor="#152855" />
          <stop offset="1" stopColor="#152855" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="moon" x2="0" y2="1">
          <stop stopColor="#fff8d5" />
          <stop offset="1" stopColor="#ffc99c" />
        </linearGradient>
        <path id="pine" d="M0 0l-2 9 1-1-4 9 2-1-4 10H7L3 16l2 1-4-9 1 1Z" />
        <path id="spark" d="M0 -5L.9 -1 4 0 1 .7 0 5 -1 .8 -4 0 -.9 -1Z" />
      </defs>
      <path fill="url(#sky)" d="M0 0H490V184H0Z" />
      {Array.from({ length: 82 }, (_, i) => (
        <circle
          key={i}
          cx={(i * 131.37) % 490}
          cy={Math.pow(((i * 73) % 71) / 71, 1.4) * 115}
          r={i % 5 === 0 ? 1 : 0.62}
          opacity={0.28 + (0.65 * (i % 7)) / 7}
          fill="#fff"
        />
      ))}
      <g fill="#ffefd4">
        <use href="#spark" x="188" y="48" />
        <use href="#spark" x="404" y="29" />
        <use href="#spark" x="455" y="69" />
        <use href="#spark" x="261" y="26" />
      </g>
      <circle cx="323" cy="80" r="47" fill="#fbe5c9" opacity=".09" />
      <circle cx="323" cy="80" r="39" fill="#fbe5c9" opacity=".13" />
      <circle cx="323" cy="80" r="33" fill="url(#moon)" />
      <g fill="none" stroke="#fae5d4" opacity=".5" strokeLinecap="round">
        <path d="m205 34 32 -13M201 36l-5 2M351 92h35m7 0h11M226 84h64M262 79h51M365 99h61M184 97h65M422 76h42" />
      </g>
      <path fill="#7c82b3" d="M30 108l110-32 51 24 37-9 46 15 19-5 32 10 61-20 47 21 57-25v97H0Z" />
      <path fill="#525f97" d="M0 116l152-26 23 18 47-6 35 17 21-1 23 4 50-9 37-11 50 14 52-16v84H0Z" />
      <path fill="#344b83" d="M0 110l159-5 73 24 23-3 19 9 52-9 70 11 94-30v77H0Z" />
      <path fill="#233966" d="M0 119l102-22 75 20 60 21 48 4 64-10 38-4 103 5v51H0Z" />
      <g fill="#1a305b">
        {Array.from({ length: 32 }, (_, i) => (
          <use
            key={i}
            href="#pine"
            transform={`translate(${159 + i * 11},${112 + Math.sin(i * 0.28) * 11 - i * 0.12}) scale(${0.6 + (i % 4) * 0.18})`}
          />
        ))}
      </g>
      <path d="M130 184l80-30 60-2 53-10 38-15 40-8 52-3 37 2v66Z" fill="#101f41" />
      <g transform="translate(370 82)">
        <path d="M-24 46V31h27V8h35v37Z" fill="#122249" />
        <path d="M-30 31l15-10 20 10ZM0 11a21 21 0 0 1 42 0Z" fill="#172952" />
        <path d="M3 10Q3-9 24-10Q10-8 10 10M-28 31l13-10 4 2-12 8" fill="#df9b87" />
        <path d="M4 12h36M20 -9L35-21l3 4-14 12" stroke="#101f41" strokeWidth="4" />
        <path
          d="M-17 34h4v5h-4zm7 0h4v5h-4zm16-18h5v8H6zm8 0h4v8h-4zm7 0h4v8h-4zm-12 16h6v9H9z"
          fill="#ffe3a5"
        />
      </g>
      <g fill="#101f41">
        {Array.from({ length: 14 }, (_, i) => (
          <use
            key={i}
            href="#pine"
            transform={`translate(${414 + i * 7} ${90 + Math.sin(i * 4) * 10 - i * 3}) scale(${1.4 + (i % 5) * 0.45})`}
          />
        ))}
      </g>
      <path fill="url(#edge)" d="M0 0h220v184H0Z" />
    </svg>
  );
}
