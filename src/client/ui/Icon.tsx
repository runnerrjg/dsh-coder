/** Monochrome icon set drawn inline so the bundle carries no icon package. */
import type { CSSProperties, ReactElement } from 'react'

/** Glyph names the workbench uses. */
export type IconName =
  | 'chevron' | 'chevron-right' | 'file' | 'folder' | 'terminal' | 'chat'
  | 'save' | 'diff' | 'back' | 'plus' | 'trash' | 'refresh' | 'collapse'
  | 'explorer' | 'search' | 'close' | 'code' | 'eye' | 'filter'
  | 'rename' | 'copy' | 'cut' | 'paste' | 'check' | 'folder-open'
  | 'more' | 'file-plus' | 'folder-plus' | 'split' | 'history' | 'settings'
  | 'plug' | 'sparkle' | 'rules' | 'play' | 'lock' | 'external' | 'warning' | 'shop'

const PATHS: Record<IconName, ReactElement> = {
  'chevron': <path d="M2 4l4 4 4-4" />,
  'chevron-right': <path d="M4 2l4 4-4 4" />,
  'file': <path d="M4 1h5l3 3v9H4z" />,
  'folder': <path d="M1 3h5l1.5 2H15v8H1z" />,
  'terminal': <><path d="M2 3h12v10H2z" /><path d="M4.5 6.5L6.5 8l-2 1.5" /><path d="M8.5 9.5h3" /></>,
  'chat': <path d="M2 3h12v8H6l-3 3v-3H2z" />,
  'save': <><path d="M2 2h10l2 2v10H2z" /><path d="M5 2v4h6V2" /><path d="M5 10h6v4H5z" /></>,
  'diff': <><path d="M4 2v10" /><path d="M12 4v10" /><path d="M2 5h4" /><path d="M10 10h4" /></>,
  'back': <path d="M7 3L3 8l4 5M3 8h9" />,
  'plus': <path d="M8 3v10M3 8h10" />,
  'trash': <><path d="M3 4h10" /><path d="M6 4V2h4v2" /><path d="M4.5 4l.7 10h5.6l.7-10" /></>,
  'refresh': <><path d="M13 8a5 5 0 1 1-1.6-3.7" /><path d="M13 2v3h-3" /></>,
  'collapse': <path d="M3 8h10" />,
  'explorer': <><path d="M2 2h4v4H2z" /><path d="M2 9h4v4H2z" /><path d="M9 2h5v12H9z" /></>,
  'search': <><circle cx="7" cy="7" r="4" /><path d="M10 10l3.5 3.5" /></>,
  'close': <path d="M4 4l8 8M12 4l-8 8" />,
  'code': <><path d="M5.5 4L2 8l3.5 4" /><path d="M10.5 4L14 8l-3.5 4" /><path d="M9 2.5l-2 11" /></>,
  'eye': <><path d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z" /><circle cx="8" cy="8" r="2" /></>,
  'filter': <><path d="M2 3h12l-4.5 5.5V14L6.5 12V8.5z" /></>,
  'rename': <><path d="M11 10h3v3h-3z" /><path d="M2 2h8l2 2v4" /><path d="M2 2v10h5" /></>,
  'copy': <><path d="M11 1H5v10h8V3z" /><path d="M9 11v3H1V4h3" /></>,
  'cut': <><circle cx="5" cy="12" r="2" /><circle cx="11" cy="12" r="2" /><path d="M5 10L8 7l3 3M8 7V2" /></>,
  'paste': <><path d="M6 2h4v2H6z" /><path d="M4 3h8v2H4z" /><path d="M3 5h10v9H3z" /></>,
  'check': <path d="M2 8l4 4 8-8" />,
  'folder-open': <><path d="M1 6h5l1.5-2H15v9H1z" /><path d="M1 6V13" /></>,
  'more': <><circle cx="3" cy="8" r="1" fill="currentColor" stroke="none" /><circle cx="8" cy="8" r="1" fill="currentColor" stroke="none" /><circle cx="13" cy="8" r="1" fill="currentColor" stroke="none" /></>,
  'file-plus': <><path d="M4 1h5l3 3v5" /><path d="M4 1v14h4" /><path d="M11 10v6M8 13h6" /></>,
  'folder-plus': <><path d="M1 3h5l1.5 2H15v3" /><path d="M1 3v10h5" /><path d="M12 10v6M9 13h6" /></>,
  'split': <><path d="M2 3h12v10H2z" /><path d="M8 3v10" /></>,
  'history': <><circle cx="8" cy="8" r="6" /><path d="M8 4.5V8l2.5 1.8" /></>,
  // Sliders rather than a gear: a cog at 14px turns into a sun, while two
  // tracks with knobs stay legible and read as "settings" in dev tools.
  'settings': <><path d="M2 4.5h4.4M9.4 4.5H14" /><circle cx="7.9" cy="4.5" r="1.5" /><path d="M2 11.5h6.4M11.4 11.5H14" /><circle cx="9.9" cy="11.5" r="1.5" /></>,
  // Two prongs into one socket reads as a connector at 14px far better than a
  // plug silhouette does.
  'plug': <><path d="M6 2v3M10 2v3" /><path d="M4 5h8v2a4 4 0 0 1-4 4 4 4 0 0 1-4-4z" /><path d="M8 13v1.5" /></>,
  'sparkle': <><path d="M8 2l1.4 3.6L13 7l-3.6 1.4L8 12l-1.4-3.6L3 7l3.6-1.4z" /><path d="M12.5 11l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" /></>,
  'rules': <><path d="M3 1.5h7l3 3v10H3z" /><path d="M5 6h6M5 8.5h6M5 11h4" /></>,
  'play': <path d="M5 3l7 5-7 5z" />,
  'lock': <><path d="M3.5 7h9v7h-9z" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></>,
  'external': <><path d="M10 2h4v4" /><path d="M14 2L7 9" /><path d="M12 9v4H3V4h4" /></>,
  'warning': <><path d="M8 2l6 11H2z" /><path d="M8 6v3.5" /><circle cx="8" cy="11.2" r=".5" fill="currentColor" stroke="none" /></>,
  'shop': <><path d="M2.5 6l1-3.5h9l1 3.5" /><path d="M2.5 6a2 2 0 0 0 4 0 2 2 0 0 0 4 0 2 2 0 0 0 4 0" /><path d="M3.5 8v5.5h9V8" /></>,
}

/** One 16px icon. */
export function Icon({ name, size = 14, style, className }: {
  name: IconName
  size?: number
  style?: CSSProperties
  className?: string
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      style={style}
      className={className}
    >
      {PATHS[name]}
    </svg>
  )
}
