const paths = {
  home:'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
  wallet:'M20 8H5a2 2 0 0 1 0-4h13v4M3 6v12q0 2 2 2h15V8m0 4h-5v4h5',
  grid:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  goals: 'M21 12a9 9 0 1 1-9-9m5 9a5 5 0 1 1-5-5m0 5 9-9m-5 5V4l4-3v3h3l-3 4Z',
  tasks: 'M9 5h12M9 12h12M9 19h12M2 5l1.5 1.5L6 3.5M2 12l1.5 1.5L6 10.5M2 19l1.5 1.5L6 17.5',
  plus: 'M5 12h14M12 5v14',
  down: 'M6 9l6 6 6-6',
  folder: 'M2 7V5q0-1 2-1h5l2 3h9q2 0 2 2v9q0 2-2 2H4q-2 0-2-2ZM2 10h20',
  date: 'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16',
  dots: 'M5 12h.1m6.9 0h.1m6.9 0h.1',
  layers: 'M2 8l10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5',
  flag: 'M5 21V4c6-5 8 4 15-1v10c-7 5-9-4-15 1',
  cloud: 'M6 18a5 5 0 0 1 0-10 7 7 0 0 1 13 2 4 4 0 0 1 0 8ZM9 13l2 2 4-4',
};
export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      stroke="currentColor"
      strokeWidth={name === 'dots' ? 3.4 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Owl() {
  return (
    <svg className="owl" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#114c47" d="M4 3Q14 11 24 8Q34 11 44 3L43 24Q42 41 24 46Q6 41 5 24Z" />
      <path fill="#9bd5b6" d="M7 10q10 0 17 8 7-8 17-8c-2 19-9 21-17 27C16 31 9 29 7 10" />
      {[16, 32].map((x) => (
        <g key={x}>
          <circle cx={x} cy="22" r="8.25" fill="#fff8df" />
          <circle cx={x} cy="22" r="4.4" fill="#0b3535" />
          <circle cx={x + 1} cy="20.5" r="1.35" fill="white" />
        </g>
      ))}
      <path d="m20 28 4 6 4-6-4-2Z" fill="#ffb347" />
    </svg>
  );
}
