// Local vector drawings. No requests to an image or font service.
export function Mark() {
  return (
    <svg className="wordmark" viewBox="0 0 42 40" aria-hidden="true">
      <path fill="#2145bd" d="M2 7 18 10Q21 11 21 14V37Q18 34 14 34L2 31Z" />
      <path fill="#2f5af3" d="M40 7 25 10Q21 11 21 14V37Q24 34 28 34L40 31Z" />
      <path fill="#7695ff" stroke="#fff" strokeWidth="1.6" d="M6 2Q17 4 21 11V35Q17 29 6 27Z" />
      <path fill="#244ed8" stroke="#fff" strokeWidth="1.6" d="M36 1Q26 4 21 11V35Q26 29 36 27Z" />
      <path fill="white" d="M30 8q.9 6 5.3 6-4.4.8-5.3 7-1-6-5.2-6.4Q29 13.8 30 8Z" />
    </svg>
  )
}
const ink = '#182a50',
  blue = '#315cec',
  yellow = '#ffd461',
  paper = '#fffef8',
  lilac = '#b6ccff'
function Glint({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <path
      transform={'translate(' + x + ' ' + y + ') scale(' + s + ')'}
      fill={yellow}
      strokeWidth="1.7"
      d="M0 -10Q.8 -1 7.5 -.5Q1 1 0 10Q-1 1 -7.5 0Q-.8 -1 0 -10Z"
    />
  )
}
export function Books() {
  return (
    <svg
      className="desk-art left-art"
      aria-hidden="true"
      viewBox="0 0 254 202"
      fill="none"
      stroke={ink}
      strokeWidth="2.05"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <defs>
        <pattern
          id="bookshading"
          width="4"
          height="4"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(35)"
        >
          <path d="M0 0V5" strokeWidth="1.4" />
        </pattern>
      </defs>
      <ellipse cx="124" cy="168" rx="100" ry="8" fill="#dce6ff" stroke="none" />
      <path d="M35 165q38-2 84-1m48 1 59 .2m-202 1 5-.5m206 0 6 .2" strokeWidth="1.5" />
      <g transform="rotate(-3 127 156)">
        <path
          d="M67 134 187 131Q196 130 192 136L192 156Q197 161 190 162L66 162Q49 162 49 148Q49 135 67 134Z"
          fill={blue}
        />
        <path d="M63 139 192 135Q186 146 192 157L64 158Q54 158 54 149Q54 140 63 139Z" fill={paper} />
        <path d="M60 139Q51 147 61 158H68Q61 148 68 139Z" fill="url(#bookshading)" strokeWidth="1" />
        <path
          d="M73 144 187 140M69 148q21-1 40-1m6-.1 30-.9m36 4-25 .3m-15 1-44 1M80 155l102-2"
          strokeWidth=".9"
          opacity=".7"
        />
        <path d="m154 146 16-.4q-4 11 2 28l-9-5-7 7q-6-16-2-30Z" fill={yellow} strokeWidth="1.6" />
      </g>
      <g transform="rotate(3 112 127)">
        <path
          d="M47 112 180 110Q197 110 200 123Q203 137 184 138L47 140Q43 140 47 134V117Q42 112 47 112Z"
          fill={yellow}
        />
        <path d="M47 117 170 115Q180 113 182 125Q182 134 174 134L47 135Q54 126 47 117Z" fill={paper} />
        <path
          d="m56 121 68-1m7 0h44m-121 4h29m-25 5 77-1m4 0h36m-57 3 42-.3m-60-5 72-2"
          strokeWidth=".95"
          opacity=".8"
        />
        <path d="M181 112q13 11 4 25m4-24q10 8 1 22" strokeWidth="1.3" />
      </g>
      <path d="M59 94 165 87 174 107 66 115Q49 114 59 94Z" fill={lilac} />
      <path d="M168 92q-5 4 1 12l-103 7q-11 0-6-12Z" fill={paper} />
      <path d="M68 103q63-6 93-7m-96 11 46-3m19-1 32-3" opacity=".7" strokeWidth="1" />
      <g transform="rotate(-5 93 67)">
        <path d="M124 58q22-13 24 2 3 15-24 21l-2-7q19-6 18-12-1-7-16 3Z" fill={paper} />
        <path d="M65 47Q63 98 95 98Q125 98 128 47Z" fill={blue} />
        <path d="M66 49Q71 91 87 96Q66 88 66 49" fill="url(#bookshading)" strokeWidth="1.2" />
        <ellipse cx="96.5" cy="47" rx="31.5" ry="8" fill={paper} />
        <path d="M70 50Q90 41 123 50Q103 59 70 50Z" fill={ink} strokeWidth="1.1" />
        <path d="M73 61q0 8 5 14" stroke="#9db8ff" strokeWidth="2.8" />
        <path d="M99 63q-1 9-11 11 10 2 11 12 2-10 11-12-9-2-11-11" fill={paper} stroke="none" />
      </g>
      <path d="M87 32C73 21 99 25 86 10m17 21c-8-9 8-11 3-19m92 93q6-24 4-45" strokeWidth="1.7" />
      <path
        d="M191 113q-14-20-16-38 20 5 16 38Zm5-13q2-17 28-24-8 21-28 24ZM202 75q-15-13-6-30 13 8 6 30Z"
        fill={lilac}
      />
      <path d="M203 77q3-19 21-28 1 23-21 28Z" fill={blue} />
      <path d="m184 90 7 20m9-13 14-13m-8-11 10-12m-13 12-5-17" strokeWidth="1.35" />
      <Glint x={47} y={74} s={0.88} />
      <Glint x={161} y={33} s={0.7} />
      <path d="m30 98-9-4m13-1-6-10m19 66-12 2M13 164h4m193-123 6-7m-16 3 2-8" strokeWidth="1.8" />
    </svg>
  )
}
export function Plane() {
  return (
    <svg
      className="desk-art right-art"
      aria-hidden="true"
      viewBox="0 0 254 202"
      fill="none"
      stroke={ink}
      strokeWidth="2.05"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <defs>
        <pattern
          id="notehatch"
          width="3.5"
          height="3.5"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <path d="M0 0V4" strokeWidth="1.05" />
        </pattern>
      </defs>
      <path
        d="M35 69C25 29 90 14 91 47C92 80 46 60 65 43C82 26 118 72 155 48"
        strokeWidth="1.8"
        strokeDasharray="5 6"
      />
      <path d="M155 44 228 15 201 70 181 52 169 64 169 50Z" fill={blue} />
      <path d="M155 44 228 15 174 48 169 50Z" fill={paper} />
      <path d="m169 50 59-35-49 36-10 13Z" fill={lilac} />
      <path d="m180 51-11 13 4-13Z" fill={ink} />
      <path d="m204 54 11-19m-17 24 2-3" stroke={paper} strokeWidth="1.6" />
      <path d="m157 55-9 4m18 5-18 12m72-4 9 6m-12-.4 3 8" strokeWidth="1.6" />
      <ellipse cx="119" cy="166" rx="101" ry="9" fill="#dce6ff" stroke="none" />
      <path d="M11 168q27-4 57-2m86 0 62-.5m6 0 17 .3" strokeWidth="1.35" />
      <path d="M38 151 61 90 147 83 129 162Z" fill={blue} />
      <path d="M43 146 53 76 149 91 133 161Z" fill={paper} />
      <path d="M47 138 78 67 161 93 145 165 60 152Z" fill="#d5e1ff" />
      <path d="M51 146Q65 115 66 66L155 79Q151 140 135 158Z" fill={paper} />
      <path d="m78 85 43 6" stroke={blue} strokeWidth="4.3" />
      <g strokeWidth="1.8">
        <path d="M75 99q29 6 58 9m-59-2q18 4 35 5m-38 3q15 2 45 7m5 1 8 1m-61-1 26 5m-29 9 48 7" />
        <path d="m135 157 9-18q-14 5-25 3Z" fill={lilac} />
      </g>
      <g transform="rotate(35 164 122)">
        <path d="M154 75H174V151L164 172 154 151Z" fill={yellow} />
        <path d="M154 151 159 147 165 151 169 147 174 151 164 172Z" fill={paper} />
        <path d="M160 164H168L164 172Z" fill={ink} />
        <path d="M154 77V68Q154 65 158 65H170Q174 65 174 68V77Z" fill={lilac} />
        <path d="M154 76H174V85H154Z" fill={paper} />
        <path d="M154 81H174m-15 4v62m10-62v62" strokeWidth="1.3" />
        <path d="M170 86H174V148L170 147Z" fill="url(#notehatch)" strokeWidth=".5" />
      </g>
      <path
        d="M90 81 93 60q2-9 8-8 7 1 6 9l-3 19q-1 9-7 7-4-1-3-6l3-18"
        stroke={ink}
        strokeWidth="2.3"
      />
      <Glint x={41} y={101} s={0.72} />
      <Glint x={204} y={132} s={1.2} />
      <Glint x={126} y={26} s={0.55} />
      <path d="m222 118 7-7m-4 19 11 1m-195-4-8 4m-2-17-13-1" strokeWidth="1.65" />
    </svg>
  )
}
export function Underline() {
  return (
    <svg className="swoop" viewBox="0 0 106 18" aria-hidden="true" preserveAspectRatio="none">
      <path
        d="M3 11C35 3 75 1 102 7M20 15Q54 9 89 11"
        fill="none"
        stroke="#3565ed"
        strokeLinecap="round"
        strokeWidth="3.7"
      />
    </svg>
  )
}
