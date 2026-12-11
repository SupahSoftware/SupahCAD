// A small stroke icon set drawn for SupahCAD (24x24, currentColor).
import type { JSX, SVGAttributes } from "preact";

type P = SVGAttributes<SVGSVGElement>;

function Svg(props: P & { children: JSX.Element | JSX.Element[] }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width={1.8}
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      {...props}
    />
  );
}

const dot = (cx: number, cy: number, r = 1.6) => <circle cx={cx} cy={cy} r={r} fill="currentColor" stroke="none" />;

export const Icons = {
  sketch: (p: P) => (
    <Svg {...p}>
      <path d="M3 17l6 3 12-6-6-3z" />
      <path d="M13 4l4 4-6 6H7v-4z" />
    </Svg>
  ),
  line: (p: P) => (
    <Svg {...p}>
      <path d="M5 19L19 5" />
      {dot(5, 19, 2)}
      {dot(19, 5, 2)}
    </Svg>
  ),
  rectangle: (p: P) => (
    <Svg {...p}>
      <rect x="4" y="6" width="16" height="12" rx="0.5" />
    </Svg>
  ),
  circle: (p: P) => (
    <Svg {...p}>
      <circle cx="12" cy="12" r="8" />
      {dot(12, 12)}
    </Svg>
  ),
  arc: (p: P) => (
    <Svg {...p}>
      <path d="M4 18a10 10 0 0 1 16 0" />
      {dot(4, 18, 2)}
      {dot(20, 18, 2)}
    </Svg>
  ),
  polygon: (p: P) => (
    <Svg {...p}>
      <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" />
    </Svg>
  ),
  point: (p: P) => (
    <Svg {...p}>
      <path d="M12 5v3M12 16v3M5 12h3M16 12h3" />
      {dot(12, 12, 2.2)}
    </Svg>
  ),
  dimension: (p: P) => (
    <Svg {...p}>
      <path d="M4 7v10M20 7v10M4 12h16" />
      <path d="M7 9.5L4.5 12 7 14.5M17 9.5l2.5 2.5-2.5 2.5" />
    </Svg>
  ),
  construction: (p: P) => (
    <Svg {...p}>
      <path d="M4 20L20 4" stroke-dasharray="3 3" />
    </Svg>
  ),
  coincident: (p: P) => (
    <Svg {...p}>
      <circle cx="9" cy="12" r="4" />
      <circle cx="15" cy="12" r="4" />
    </Svg>
  ),
  horizontal: (p: P) => (
    <Svg {...p}>
      <path d="M3 12h18" />
      <path d="M7 6v4M7 14v4M17 6v4M17 14v4" stroke-width="1.2" />
    </Svg>
  ),
  vertical: (p: P) => (
    <Svg {...p}>
      <path d="M12 3v18" />
      <path d="M6 7h4M14 7h4M6 17h4M14 17h4" stroke-width="1.2" />
    </Svg>
  ),
  parallel: (p: P) => (
    <Svg {...p}>
      <path d="M6 19L14 5M11 19L19 5" />
    </Svg>
  ),
  perpendicular: (p: P) => (
    <Svg {...p}>
      <path d="M4 19h16M12 19V5" />
      <path d="M12 15h4v4" stroke-width="1.2" />
    </Svg>
  ),
  equal: (p: P) => (
    <Svg {...p}>
      <path d="M5 9h14M5 15h14" />
    </Svg>
  ),
  tangent: (p: P) => (
    <Svg {...p}>
      <circle cx="12" cy="13" r="6" />
      <path d="M3 7h18" />
    </Svg>
  ),
  midpoint: (p: P) => (
    <Svg {...p}>
      <path d="M3 16h18" />
      <path d="M12 6l-3 4h6z" fill="currentColor" stroke="none" />
      {dot(12, 16, 2.2)}
    </Svg>
  ),
  fix: (p: P) => (
    <Svg {...p}>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </Svg>
  ),
  extrude: (p: P) => (
    <Svg {...p}>
      <path d="M4 15l8 4 8-4-8-4z" />
      <path d="M12 11V3M9 6l3-3 3 3" />
    </Svg>
  ),
  fillet: (p: P) => (
    <Svg {...p}>
      <path d="M4 20V12a8 8 0 0 1 8-8h8" />
      <path d="M4 20h16V4" stroke-width="1.2" stroke-dasharray="2 2" />
    </Svg>
  ),
  chamfer: (p: P) => (
    <Svg {...p}>
      <path d="M4 20V11l7-7h9" />
      <path d="M4 20h16V4" stroke-width="1.2" stroke-dasharray="2 2" />
    </Svg>
  ),
  hole: (p: P) => (
    <Svg {...p}>
      <ellipse cx="12" cy="7" rx="6" ry="2.5" />
      <path d="M6 7v10c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V7" stroke-dasharray="2 2" />
    </Svg>
  ),
  check: (p: P) => (
    <Svg {...p}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </Svg>
  ),
  close: (p: P) => (
    <Svg {...p}>
      <path d="M6 6l12 12M18 6L6 18" />
    </Svg>
  ),
  undo: (p: P) => (
    <Svg {...p}>
      <path d="M9 14L4 9l5-5" />
      <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
    </Svg>
  ),
  redo: (p: P) => (
    <Svg {...p}>
      <path d="M15 14l5-5-5-5" />
      <path d="M20 9H10a6 6 0 0 0 0 12h3" />
    </Svg>
  ),
  save: (p: P) => (
    <Svg {...p}>
      <path d="M5 4h11l3 3v13H5z" />
      <path d="M8 4v5h7V4M8 20v-6h8v6" />
    </Svg>
  ),
  folder: (p: P) => (
    <Svg {...p}>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </Svg>
  ),
  add: (p: P) => (
    <Svg {...p}>
      <path d="M12 5v14M5 12h14" />
    </Svg>
  ),
  download: (p: P) => (
    <Svg {...p}>
      <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
    </Svg>
  ),
  settings: (p: P) => (
    <Svg {...p}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" />
    </Svg>
  ),
  trash: (p: P) => (
    <Svg {...p}>
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
    </Svg>
  ),
  edit: (p: P) => (
    <Svg {...p}>
      <path d="M4 20h4L19 9l-4-4L4 16z" />
    </Svg>
  ),
  rename: (p: P) => (
    <Svg {...p}>
      <path d="M4 7h10M4 12h7M4 17h5" />
      <path d="M17 5v14M15 5h4M15 19h4" />
    </Svg>
  ),
  eyeOff: (p: P) => (
    <Svg {...p}>
      <path d="M3 3l18 18M10.6 6.1A9.7 9.7 0 0 1 12 6c5 0 9 6 9 6a15 15 0 0 1-2.6 3.2M6.6 7.6C4.3 9.2 3 12 3 12s4 6 9 6a8.6 8.6 0 0 0 4.2-1.1" />
    </Svg>
  ),
  eye: (p: P) => (
    <Svg {...p}>
      <path d="M3 12s4-6 9-6 9 6 9 6-4 6-9 6-9-6-9-6z" />
      <circle cx="12" cy="12" r="2.5" />
    </Svg>
  ),
  home: (p: P) => (
    <Svg {...p}>
      <path d="M4 11l8-7 8 7M6 9.5V20h12V9.5" />
    </Svg>
  ),
  fit: (p: P) => (
    <Svg {...p}>
      <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
    </Svg>
  ),
  cube: (p: P) => (
    <Svg {...p}>
      <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" />
      <path d="M4 7.5l8 4.5 8-4.5M12 12v9" />
    </Svg>
  ),
  info: (p: P) => (
    <Svg {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7.5v.5" />
    </Svg>
  ),
  warning: (p: P) => (
    <Svg {...p}>
      <path d="M12 3l10 18H2z" />
      <path d="M12 10v5M12 18v.5" />
    </Svg>
  ),
  file: (p: P) => (
    <Svg {...p}>
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M14 3v4h4" />
    </Svg>
  ),
  plane: (p: P) => (
    <Svg {...p}>
      <path d="M3 15l6-8h12l-6 8z" />
    </Svg>
  ),
  origin: (p: P) => (
    <Svg {...p}>
      <path d="M12 12V4M12 12l7 4M12 12l-7 4" />
      {dot(12, 12, 2)}
    </Svg>
  ),
  chevronDown: (p: P) => (
    <Svg {...p}>
      <path d="M6 9l6 6 6-6" />
    </Svg>
  ),
  flip: (p: P) => (
    <Svg {...p}>
      <path d="M7 4v16M4 7l3-3 3 3M17 20V4M14 17l3 3 3-3" />
    </Svg>
  ),
  keyboard: (p: P) => (
    <Svg {...p}>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10" />
    </Svg>
  ),
};

export type IconName = keyof typeof Icons;

export function Icon({ name, ...rest }: { name: IconName } & P) {
  const C = Icons[name];
  return <C {...rest} />;
}
