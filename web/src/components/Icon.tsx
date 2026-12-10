import type { ReactNode } from 'react';
import ChatBubblesIcon from './ChatBubblesIcon.tsx';

/** Flat line icons (24px grid, 2px stroke). `filled` is the selected state; only icons that have one honour it. */
const OUTLINE: Record<string, ReactNode> = {
  chat: <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
  // `users`, `task` and `bell` are the rail's set, with `chats`: closed, rounded shapes about 18 units tall.
  task: <><rect x="3.8" y="3.8" width="16.4" height="16.4" rx="4.5" /><path d="m8.2 12.4 2.7 2.7 4.9-5.8" /></>,
  bell: <><path d="M12 3.1c-3.4 0-5.9 2.5-5.9 5.8 0 2.5-.6 3.7-1.5 4.9-1 1.5 0 3.3 1.7 3.3h11.4c1.7 0 2.7-1.8 1.7-3.3-.9-1.2-1.5-2.4-1.5-4.9 0-3.3-2.5-5.8-5.9-5.8z" /><path d="M9.5 20.2a2.8 2.8 0 0 0 5 0" /></>,
  x: <path d="M18 6 6 18M6 6l12 12" />,
  'chevron-down': <path d="m6 9 6 6 6-6" />,
  'chevron-right': <path d="m9 18 6-6-6-6" />,
  sliders: <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />,
  // Gear, for Workspace settings and Account settings: six round teeth, so it stays clear at 16–18px.
  gear: <><path d="M8.49 5.82Q9.46 5.26 9.63 3.81L9.65 3.69Q9.82 2.24 11.32 2.24L12.68 2.24Q14.18 2.24 14.35 3.69L14.37 3.81Q14.54 5.26 15.51 5.82L15.59 5.87Q16.57 6.43 17.91 5.86L18.02 5.81Q19.36 5.23 20.11 6.53L20.79 7.71Q21.54 9.01 20.37 9.88L20.27 9.96Q19.1 10.83 19.1 11.95L19.1 12.05Q19.1 13.17 20.27 14.04L20.37 14.12Q21.54 14.99 20.79 16.29L20.11 17.47Q19.36 18.77 18.02 18.19L17.91 18.14Q16.57 17.57 15.59 18.13L15.51 18.18Q14.54 18.74 14.37 20.19L14.35 20.31Q14.18 21.76 12.68 21.76L11.32 21.76Q9.82 21.76 9.65 20.31L9.63 20.19Q9.46 18.74 8.49 18.18L8.41 18.13Q7.43 17.57 6.09 18.14L5.98 18.19Q4.64 18.77 3.89 17.47L3.21 16.29Q2.46 14.99 3.63 14.12L3.73 14.04Q4.9 13.17 4.9 12.05L4.9 11.95Q4.9 10.83 3.73 9.96L3.63 9.88Q2.46 9.01 3.21 7.71L3.89 6.53Q4.64 5.23 5.98 5.81L6.09 5.86Q7.43 6.43 8.41 5.87z" /><circle cx="12" cy="12" r="3" /></>,
  edit: <><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z" /></>,
  download: <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />,
  folder: <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />,
  // Home (stage 50): the first row of the sidebar's Projects list. A house with a door.
  // HQ (stage 50): the sidebar switch's first half. An office tower with a lower wing and windows, on the ground: not a house.
  building: <><path d="M3 21h18" /><path d="M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16" /><path d="M15 9h2a2 2 0 0 1 2 2v10" /><path d="M9 7h2M9 11h2M9 15h2" /></>,
  'folder-open': <path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2" />,
  branch: <><path d="M6 3v12" /><circle cx="18" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M18 9a9 9 0 0 1-9 9" /></>,
  warning: <><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><path d="M12 9v4M12 17h.01" /></>,
  stop: <rect x="6" y="6" width="12" height="12" rx="2" />,
  user: <><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></>,
  male: <><circle cx="10" cy="14" r="6" /><path d="M14.2 9.8 21 3M15 3h6v6" /></>,
  female: <><circle cx="12" cy="9" r="6" /><path d="M12 15v7M9 19h6" /></>,
  info: <><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></>,
  'code-block': <><path d="M9 8 5 12l4 4M15 8l4 4-4 4" /><path d="M3 4h18M3 20h18" /></>,
  code: <path d="m16 18 6-6-6-6M8 6l-6 6 6 6" />,
  smile: <><circle cx="12" cy="12" r="10" /><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01" /></>,
  send: <path d="M22 2 11 13M22 2l-7 20-4-9-9-4z" />,
  'arrow-left': <path d="M19 12H5M12 19l-7-7 7-7" />,
  'arrow-right': <path d="M5 12h14M12 5l7 7-7 7" />,
  'arrow-down': <path d="M12 5v14M19 12l-7 7-7-7" />,
  bold: <path d="M6 4h8a4 4 0 0 1 0 8H6zM6 12h9a4 4 0 0 1 0 8H6z" />,
  italic: <path d="M19 4h-9M14 20H5M15 4 9 20" />,
  strike: <path d="M16 4H9a3 3 0 0 0-2.83 4M14 12a4 4 0 0 1 0 8H6M4 12h16" />,
  link: <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />,
  'list-ul': <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />,
  'list-ol': <path d="M10 6h11M10 12h11M10 18h11M4 6h1v4M4 10h2M6 18H4c0-1 2-2 2-3s-1-1.5-2-1" />,
  quote: <path d="M4 4v16M9 8h11M9 12h11M9 16h7" />,
  at: <><circle cx="12" cy="12" r="4" /><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-3.92 7.94" /></>,
  search: <><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  // Write, like Slack's compose: a square open at its top-right corner, with a pencil writing into that corner.
  write: <><path d="M11 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5" /><path d="M17.6 3.4a2 2 0 0 1 2.9 2.9L12.3 14.5 9 15.1l.6-3.3z" /></>,
  grid: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
  check: <path d="M20 6 9 17l-5-5" />,
  'x-circle': <><circle cx="12" cy="12" r="10" /><path d="m15 9-6 6M9 9l6 6" /></>,
  more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
  file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /></>,
  'file-text': <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8" /></>,
  table: <><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M3 15h18M9 3v18" /></>,
  globe: <><circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></>,
  external: <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3" />,
  'chevron-left': <path d="m15 18-6-6 6-6" />,
  copy: <><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></>,
  trash: <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6" />,
  unread: <path d="m2 12.5 4.5 4.5L15 8.5M11 16l1 1 9.5-9.5" />,
  'check-circle': <><circle cx="12" cy="12" r="10" /><path d="m8 12 3 3 5-6" /></>,
  bookmark: <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />,
  reply: <><path d="M12 3a9 9 0 1 0 4.2 17H21v-4.8A9 9 0 0 0 12 3z" /><path d="M8 10h8M8 14h5" /></>,
  flag: <path d="M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 8 2a6 6 0 0 0 3.6-1.2.6.6 0 0 1 .4.6V14a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.5" />,
  hash: <path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18" />,
  'hash-square': <><rect x="3" y="3" width="18" height="18" rx="3" /><path d="M7.5 10h9m-9 4h9M10.5 7.5l-1 9m5-9-1 9" strokeWidth="1.75" /></>,
  eraser: <path d="m7 21-4.3-4.3a1 1 0 0 1 0-1.4l10-10a1 1 0 0 1 1.4 0l5.6 5.6a1 1 0 0 1 0 1.4L11 21M22 21H7M5 11l9 9" />,
  maximize: <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />,
  type: <path d="M4 7V4h16v3M9 20h6M12 4v16" />,
  terminal: <path d="m4 17 6-6-6-6M12 19h8" />,
  'arrow-up-right': <path d="M7 17 17 7M7 7h10v10" />,
  palette: <><path d="M12 22a10 10 0 1 1 10-10c0 2.8-2.2 4-4.5 4H15a2 2 0 0 0-1.5 3.3c.4.5.5.9.5 1.3 0 .9-.8 1.4-2 1.4z" /><path d="M7 12.5h.01M8.5 8h.01M13 6h.01M17 9.5h.01" strokeWidth="2.5" /></>,
  image: <><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="9" cy="9" r="2" /><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" /></>,
  bot: <><rect x="3" y="8" width="18" height="12" rx="3" /><path d="M12 8V4M9 14h.01M15 14h.01" /></>,
  users: <><circle cx="9" cy="7.3" r="3.6" /><path d="M9 13.6c-3.5 0-6.2 1.9-6.2 4.5 0 1.3 1 2.2 2.3 2.2h7.8c1.3 0 2.3-.9 2.3-2.2 0-2.6-2.7-4.5-6.2-4.5z" /><path d="M15.3 3.9a3.6 3.6 0 0 1 0 6.8M17.6 13.9c2.1.6 3.6 2.1 3.6 4.2 0 1.3-1 2.2-2.3 2.2" /></>,
  rows: <><rect x="3.5" y="4.5" width="17" height="6" rx="1.5" /><rect x="3.5" y="13.5" width="17" height="6" rx="1.5" /></>,
  // A window with its right panel: the Status panel's toggle in a channel's header.
  'panel-right': <><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M15 4v16" /></>,
  clipboard: <><rect x="5" y="4" width="14" height="17" rx="2" /><rect x="9" y="2.5" width="6" height="3.5" rx="1" /><path d="M9 11h6M9 15h4" /></>,
  star: <path d="M12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2Z" />,
  archive: <><rect x="2" y="3" width="20" height="5" rx="1" /><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4" /></>,
  shield: <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />,
  // Randomize: a die showing five.
  dice: <><rect x="3" y="3" width="18" height="18" rx="4" /><path d="M8 8h.01M16 8h.01M12 12h.01M8 16h.01M16 16h.01" strokeWidth="3" /></>,
  // Generate: a big four-point spark with a small one.
  sparkle: <><path d="M10 3.5 11.6 8.4a2 2 0 0 0 1.3 1.3L17.8 11.3 12.9 12.9a2 2 0 0 0-1.3 1.3L10 19.1 8.4 14.2a2 2 0 0 0-1.3-1.3L2.2 11.3 7.1 9.7a2 2 0 0 0 1.3-1.3z" /><path d="M19 3v4M17 5h4" /></>,
  // Sort: an up arrow and a down arrow, on their own vertical lines.
  sort: <><path d="m21 16-4 4-4-4M17 20V4" /><path d="m3 8 4-4 4 4M7 4v16" /></>,
  // Suitcase: a body with a handle on top and a clasp line across.
  briefcase: <><rect x="2" y="7" width="20" height="14" rx="2" /><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2M2 13h20" /></>,
  // Wrench, for Edit settings.
  wrench: <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />,
  // Crown, for the admin.
  crown: <><path d="m2 8 5 4 5-7 5 7 5-4-2 11H4z" /><path d="M4 22h16" /></>,
  // A question: a question mark in a circle.
  help: <><circle cx="12" cy="12" r="10" /><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01" /></>,
  // A pull request: a branch whose change points back into the line it came from.
  'pull-request': <><circle cx="18" cy="18" r="3" /><circle cx="6" cy="6" r="3" /><path d="M13 6h3a2 2 0 0 1 2 2v7M6 9v12" /></>,
  // A merge: a branch joining the main line.
  merge: <><circle cx="18" cy="18" r="3" /><circle cx="6" cy="6" r="3" /><path d="M6 21V9a9 9 0 0 0 9 9" /></>,
  // Usage: three bars of a chart on a baseline.
  chart: <><path d="M3 21h18" /><rect x="5" y="11" width="3.5" height="7" rx="1" /><rect x="10.25" y="5" width="3.5" height="13" rx="1" /><rect x="15.5" y="8" width="3.5" height="10" rx="1" /></>,
  // Reload: one arrow most of the way round, lighter than `refresh`.
  reload: <><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /></>,
  // Refresh: two arrows chasing each other in a circle.
  refresh: <><path d="M23 4v6h-6M1 20v-6h6" /><path d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10M3.51 15a9 9 0 0 0 14.85 3.36L23 14" /></>,
};

const FILLED: Record<string, ReactNode> = {
  chat: <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" fill="currentColor" />,
  // The check and the door are real holes, so the picked box shows through them in every theme.
  task: <path fill="currentColor" stroke="none" fillRule="evenodd" d="M8.3 3h7.4A5.3 5.3 0 0 1 21 8.3v7.4a5.3 5.3 0 0 1-5.3 5.3H8.3A5.3 5.3 0 0 1 3 15.7V8.3A5.3 5.3 0 0 1 8.3 3zM8.91 11.69 10.84 13.62 15.04 8.65a1 1 0 0 1 1.52 1.3l-4.9 5.8a1 1 0 0 1-1.47.06l-2.7-2.7a1 1 0 0 1 1.42-1.42z" />,
  bell: <><path d="M12 3.1c-3.4 0-5.9 2.5-5.9 5.8 0 2.5-.6 3.7-1.5 4.9-1 1.5 0 3.3 1.7 3.3h11.4c1.7 0 2.7-1.8 1.7-3.3-.9-1.2-1.5-2.4-1.5-4.9 0-3.3-2.5-5.8-5.9-5.8z" fill="currentColor" /><path d="M9.5 20.2a2.8 2.8 0 0 0 5 0" /></>,
  folder: <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" fill="currentColor" />,
  building: <path fill="currentColor" stroke="none" fillRule="evenodd" d="M4 20V5a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v4h2a3 3 0 0 1 3 3v8h.25a1 1 0 0 1 0 2H2.75a1 1 0 0 1 0-2H4ZM7.5 6v2.5h5V6zm0 4.5V13h5v-2.5zm0 4.5v2.5h5V15z" />,
  'folder-open': <path fill="currentColor" stroke="none" d="M2 6a3 3 0 0 1 3-3h3.5a3 3 0 0 1 2.4 1.2L12.3 6H17a3 3 0 0 1 3 3v1h1a1.5 1.5 0 0 1 1.4 2.1l-2.5 7A3 3 0 0 1 17.1 21H5a3 3 0 0 1-3-3z" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />,
  send: <path d="M22 2 11 13M22 2l-7 20-4-9-9-4z" fill="currentColor" />,
  users: <g fill="currentColor"><circle cx="9" cy="7.3" r="3.6" /><path d="M9 13.6c-3.5 0-6.2 1.9-6.2 4.5 0 1.3 1 2.2 2.3 2.2h7.8c1.3 0 2.3-.9 2.3-2.2 0-2.6-2.7-4.5-6.2-4.5z" /><path d="M15.9 4.2a3.4 3.4 0 0 1 0 6.2zM18.1 14.4c1.9.6 3.1 2 3.1 3.7 0 1.2-.9 2.1-2.2 2.2.1-2-.1-4.2-.9-5.9z" /></g>,
  rows: <><rect x="3.5" y="4.5" width="17" height="6" rx="1.5" fill="currentColor" /><rect x="3.5" y="13.5" width="17" height="6" rx="1.5" fill="currentColor" /></>,
  'panel-right': <><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M15 4h3.5a2.5 2.5 0 0 1 2.5 2.5v11a2.5 2.5 0 0 1-2.5 2.5H15z" fill="currentColor" /></>,
  grid: <g fill="currentColor"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></g>,
  star: <path d="M12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2Z" fill="currentColor" />,
};

/** Icons drawn in their own component (the rail's chat bubbles). */
const SPECIAL: Record<string, (p: { size: number; filled: boolean }) => ReactNode> = {
  chats: ({ size, filled }) => <ChatBubblesIcon size={size} filled={filled} />,
};

/** `stroke` is the line width on the 24px grid (2 by default; the rail's big icons use a lighter line). */
export default function Icon({ name, size = 14, filled = false, stroke = 2, className }: { name: string; size?: number; filled?: boolean; stroke?: number; className?: string }) {
  const special = SPECIAL[name];
  if (special) return <>{special({ size, filled })}</>;
  const body = (filled ? FILLED[name] : undefined) ?? OUTLINE[name];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className ?? ''}`} aria-hidden focusable="false">
      {body}
    </svg>
  );
}
