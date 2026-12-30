/** Local vector art: no image downloads or continuously running decoration. */
export default function GamePreview({ kind }: { kind: 'match' | 'snake' }) {
  return (
    <div className={`game-preview preview-${kind}`} aria-hidden="true">
      <svg viewBox="0 0 400 230" fill="none">
        <defs>
          <pattern
            id={`game-dots-${kind}`}
            width="24"
            height="24"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="12" cy="12" r="1" fill="#cbb9a4" />
          </pattern>
        </defs>
        <rect width="400" height="230" fill={`url(#game-dots-${kind})`} />
        {kind === 'match' ? (
          <>
            <path
              d="M139 141c67 39 72-86 123-39"
              stroke="#b1977d"
              strokeWidth="2"
              strokeDasharray="5 6"
            />
            <g transform="translate(72 44) rotate(-10 64 73)">
              <rect
                x="3"
                y="6"
                width="122"
                height="144"
                rx="13"
                fill="#a0805c"
                opacity=".15"
              />
              <rect
                width="122"
                height="144"
                rx="13"
                fill="#fffcf6"
                stroke="#bc9e7e"
              />
              <text
                x="61"
                y="77"
                textAnchor="middle"
                fill="#634735"
                fontFamily="var(--font-editorial)"
                fontSize="26"
                fontStyle="italic"
              >
                hello
              </text>
              <path d="M42 103h38" stroke="#d2bd9f" />
            </g>
            <g transform="translate(209 47) rotate(9 62 71)">
              <rect
                x="3"
                y="6"
                width="122"
                height="144"
                rx="13"
                fill="#a0805c"
                opacity=".15"
              />
              <rect
                width="122"
                height="144"
                rx="13"
                fill="#e3d4bf"
                stroke="#bc9e7e"
              />
              <text
                x="61"
                y="77"
                textAnchor="middle"
                fill="#634735"
                fontFamily="var(--font-editorial)"
                fontSize="26"
                fontStyle="italic"
              >
                xin chào
              </text>
              <circle cx="61" cy="104" r="10" fill="#6e805b" />
              <path d="m56 104 3 3 7-7" stroke="#fff9ed" strokeWidth="2" />
            </g>
          </>
        ) : (
          <>
            <path
              d="M95 158h59a23 23 0 0 0 23-23v-29a23 23 0 0 1 23-23h66"
              stroke="#ac927b"
              strokeWidth="30"
              strokeLinecap="round"
              opacity=".22"
              transform="translate(0 5)"
            />
            <path
              d="M95 158h59a23 23 0 0 0 23-23v-29a23 23 0 0 1 23-23h66"
              stroke="#80634b"
              strokeWidth="28"
              strokeLinecap="round"
            />
            {[110, 134, 160, 177, 192, 215, 237].map((x, i) => (
              <circle
                key={x}
                cx={x}
                cy={i < 3 ? 158 : i === 3 ? 120 : 83}
                r="3.5"
                fill="#cbb293"
              />
            ))}
            <rect
              x="249"
              y="67"
              width="34"
              height="32"
              rx="12"
              fill="#4e392b"
            />
            <circle cx="273" cy="74" r="4" fill="#fff6e8" />
            <circle cx="273" cy="92" r="4" fill="#fff6e8" />
            <circle cx="274" cy="74" r="2" fill="#35271f" />
            <circle cx="274" cy="92" r="2" fill="#35271f" />
            <circle cx="325" cy="83" r="26" fill="#c69b3f" opacity=".12" />
            <path
              d="M325 74c-20-15-22 26-2 22 21 7 26-37 2-22"
              fill="#bf8a2b"
            />
            <path d="M325 74q-2-13 9-16" stroke="#81643b" strokeWidth="2" />
            <ellipse cx="335" cy="64" rx="6" ry="3" fill="#c4ad62" />
            <path d="M85 69c-15-12-19 21-2 19 17 5 21-30 2-19" fill="#758658" />
            <path d="M85 69q-2-10 6-13" stroke="#6d6640" strokeWidth="2" />
          </>
        )}
      </svg>
    </div>
  )
}
