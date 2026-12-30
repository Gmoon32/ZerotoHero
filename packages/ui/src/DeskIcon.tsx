import type { ReactNode } from 'react'
// Lucide-derived SVGs: chevron-up, ellipsis, archive, archive-restore.
// Attribution and license: public/licenses/lucide-LICENSE.txt.
const paths: Record<string, ReactNode> = {
  'arrow-left': <path d="M19 12H5m6-6-6 6 6 6" />,
  'arrow-right': <path d="M5 12h14m-6-6 6 6-6 6" />,
  'chevron-left': <path d="m15 6-6 6 6 6" />,
  'chevron-right': <path d="m9 6 6 6-6 6" />,
  'chevron-up': <path d="m18 15-6-6-6 6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  x: <path d="m6 6 12 12M18 6 6 18" />,
  check: <path d="m5 12 4 4L19 6" />,
  star: (
    <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z" />
  ),
  book: (
    <>
      <path d="M12 5v15M3 4c4-1 6 0 9 2 3-2 5-3 9-2v15c-4-1-6 0-9 2-3-2-5-3-9-2Z" />
    </>
  ),
  card: (
    <>
      <rect x="3" y="6" width="16" height="15" rx="2" />
      <path d="M7 3h12a2 2 0 0 1 2 2v12M7 11h8M7 15h5" />
    </>
  ),
  learn: (
    <>
      <path d="m3 9 9-5 9 5-9 5ZM7 12v5c3 3 7 3 10 0v-5M21 9v7" />
    </>
  ),
  test: (
    <>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 4V2h6v2M9 10h6M9 14h6M9 18h3" />
    </>
  ),
  clipboard: (
    <>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 4V2h6v2M9 10h6M9 14h6" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 10a8 8 0 0 0-14-5L3 8m0-5v5h5M4 14a8 8 0 0 0 14 5l3-3m0 5v-5h-5" />
    </>
  ),
  shuffle: (
    <>
      <path d="M3 6h3c4 0 8 12 12 12h3m-4-4 4 4-4 4M3 18h3c2 0 3-2 5-5m3-6c1-1 2-1 4-1h3m-4-4 4 4-4 4" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m16 16 5 5" />
    </>
  ),
  gear: (
    <>
      <path d="m9 3-.7 2.4-2.2 1-2.3-.5-1.5 2.6 1.6 1.9v2.5l-1.6 1.9 1.5 2.6 2.3-.5 2.2 1L9 21h6l.7-2.4 2.2-1 2.3.5 1.5-2.6-1.6-1.9v-2.5l1.6-1.9-1.5-2.6-2.3.5-2.2-1L15 3Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  ellipsis: (
    <>
      <circle cx="12" cy="12" r="1" />
      <circle cx="19" cy="12" r="1" />
      <circle cx="5" cy="12" r="1" />
    </>
  ),
  archive: (
    <>
      <rect width="20" height="5" x="2" y="3" rx="1" />
      <path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4" />
    </>
  ),
  'archive-restore': (
    <>
      <rect width="20" height="5" x="2" y="3" rx="1" />
      <path d="M4 8v11a2 2 0 0 0 2 2h2m12-13v11a2 2 0 0 1-2 2h-2m-7-6 3-3 3 3m-3-3v9" />
    </>
  ),
  pencil: (
    <>
      <path d="m15 4 5 5M4 20l5-1L21 7a3 3 0 0 0-4-4L5 15Z" />
    </>
  ),
  trash: (
    <>
      <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21v-2c0-6 16-6 16 0v2" />
    </>
  ),
  volume: (
    <>
      <path d="M4 9h4l5-5v16l-5-5H4ZM17 8c3 2 3 6 0 8M20 5c5 4 5 10 0 14" />
    </>
  ),
  home: (
    <>
      <path d="m3 10 9-7 9 7v11h-7v-7h-4v7H3Z" />
    </>
  ),
  alert: (
    <>
      <path d="m12 3 10 18H2ZM12 9v5m0 3v.1" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12c5-9 15-9 20 0-5 9-15 9-20 0" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10" width="14" height="11" rx="2" />
      <path d="M8 10V6a4 4 0 0 1 8 0v4M12 14v3" />
    </>
  ),
  logout: (
    <>
      <path d="M9 3H3v18h6M9 12h12m-5-5 5 5-5 5" />
    </>
  ),
  link: (
    <>
      <path d="m10 7 3-3a5 5 0 0 1 7 7l-3 3M14 17l-3 3a5 5 0 0 1-7-7l3-3m1 6 8-8" />
    </>
  ),
  trophy: (
    <>
      <path d="M7 3h10v6a5 5 0 0 1-10 0ZM7 5H3v3a4 4 0 0 0 4 4m10-7h4v3a4 4 0 0 1-4 4M12 14v7m-4 0h8" />
    </>
  ),
}
export default function DeskIcon({
  name,
  className,
  filled,
}: {
  name: string
  className?: string
  filled?: boolean
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={filled && name === 'star' ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {paths[name] || paths.book}
    </svg>
  )
}
