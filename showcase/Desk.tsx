export function Desk({ passed }: { passed: boolean }) {
  return (
    <svg viewBox="0 0 600 520">
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor="#202557" />
          <stop offset=".6" stopColor="#7365b3" />
          <stop offset="1" stopColor="#ff9a84" />
        </linearGradient>
        <linearGradient id="shell" x2=".25" y2="1">
          <stop stopColor="#fffada" />
          <stop offset=".55" stopColor="#ffd4aa" />
          <stop offset=".8" stopColor="#e99982" />
          <stop offset="1" stopColor="#93628b" />
        </linearGradient>
        <linearGradient id="metal" x2=".3" y2="1">
          <stop stopColor="#999adf" />
          <stop offset="1" stopColor="#48447c" />
        </linearGradient>
        <clipPath id="window">
          <rect x="42" y="24" width="516" height="420" rx="204" />
        </clipPath>
      </defs>
      <g clipPath="url(#window)">
        <rect width="600" height="450" fill="url(#sky)" />
        <circle cx="427" cy="127" r="86" fill="#ffd59b" opacity=".08" />
        <circle cx="427" cy="127" r="65" fill="#ffe4ac" />
        <path fill="#ffcc97" d="M365 143 Q455 163 491 114Q489 179 428 192Q377 191 365 143" />
        {Array.from({ length: 54 }, (_, i) => (
          <circle
            key={i}
            cx={((i * 137) % 520) + 40}
            cy={((i * i * 37) % 295) + 24}
            r={(i % 3) * 0.6 + 0.65}
            fill="#fff4d6"
          />
        ))}
        <path
          fill="#ffd2c0"
          opacity=".55"
          d="M380 169q11-13 44-9q19-26 47-4q46-6 57 13M44 208q14-19 50-16q17-18 38 0q44 0 56 16"
        />
        {[0, 1].map((n) => (
          <g key={n}>
            {Array.from({ length: 19 }, (_, i) => (
              <g
                key={i}
                transform={'translate(' + i * 34 + ',' + (233 + n * 62 + ((i * 71 + n * 43) % 94)) + ')'}
              >
                <path fill={n ? '#252450' : '#49447f'} d="M0 0h36v230H0zM7 0v-9h16v9" />
                {[0, 1, 2, 3, 4].map((j) => (
                  <rect
                    key={j}
                    x={6 + ((i * j) % 3) * 8}
                    y={10 + j * 17}
                    width="5"
                    height="8"
                    fill={(j + i) % 2 ? '#ffc284' : '#9f95ed'}
                  />
                ))}
              </g>
            ))}
          </g>
        ))}
      </g>
      <path stroke="#6a619c" strokeWidth="12" strokeLinecap="round" d="M23 432H577" />
      <ellipse cx="300" cy="449" rx="245" ry="17" fill="#070b22" />
      <g stroke="#171635" strokeWidth="7" strokeLinejoin="round">
        <path fill="url(#shell)" d="M340 314q104-44 113 116H254q0-108 86-116" />
        <path fill="#fb7e50" d="M253 292q64 23 147-15l10 36q-86 43-160 11Z" />
        <g className="head">
          <path d="M283 151l-15-44" stroke="#ffbc85" />
          <circle cx="266" cy="102" r="12" fill="#ff8d59" />
          <rect x="166" y="143" width="267" height="174" rx="82" fill="url(#shell)" />
          <path fill="#3b3969" d="M204 154Q117 101 121 253Q135 292 170 244Z" />
          <rect x="175" y="174" width="211" height="122" rx="58" fill="#151838" />
          <path stroke="#383c66" strokeLinecap="round" d="M198 217q12-29 48-29" />
          <path
            fill="url(#metal)"
            d="M393 187Q387 114 444 152Q493 191 480 274Q466 309 427 280Q398 251 393 187"
          />
          <path stroke="#d7c8fa" strokeLinecap="round" d="M422 166q29 15 38 58" />
          <g stroke="#97fff4" strokeLinecap="round" strokeWidth="14" fill="none" className="eyes">
            <path d={passed ? 'M214 234q12-24 24 0m64 0q12-24 24 0' : 'M229 216v20M314 216v20'} />
          </g>
          <path stroke="#ffb38c" strokeLinecap="round" d="M207 253h13m103 0h13" />
          <path fill="#fff5d9" stroke="none" d="M259 239q11-5 23 0q-10 22-23 0" />
          <path fill="none" stroke="#fff5d9" strokeWidth="4" d="M253 253q9 10 18-4q7 13 17 3" />
        </g>
        <g className="paw">
          <rect x="335" y="377" width="80" height="52" rx="24" fill="url(#shell)" />
          <path d="M362 412v14m20-14v14" strokeWidth="4" />
        </g>
        <path fill="url(#metal)" d="M65 301q-4-12 13-12h183q12 0 16 15l33 110H98Z" />
        <rect x="94" y="410" width="281" height="23" rx="11" fill="#afaee4" />
        <path
          stroke="#fff2c8"
          strokeWidth="8"
          fill="none"
          d="M165 336l-14 15 21 14m28-29 21 15-14 14m-23-37 6 44"
        />
        <path stroke="#ffb380" fill="none" strokeWidth="12" d="M518 372q52-10 25 28l-24 6" />
        <path fill="#ff915c" d="M459 355h68l-4 58q-2 18-19 18h-23q-18 0-18-18Z" />
      </g>
      <g className="steam" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round">
        <path d="M482 338q11-11 0-24t1-23m18 44q9-9 0-22" />
      </g>
      <path
        fill="#fff1cb"
        d="M121 96l5 17 16 5-16 4-5 17-5-17-16-4 16-5ZM337 50l4 12 12 4-12 4-4 12-4-12-12-4 12-4Z"
      />
    </svg>
  );
}
