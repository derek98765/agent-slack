import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, isAbsolute, join, relative, sep } from 'node:path';
import { PREVIEW_PAGES_MAX } from 'shared';
import { devCommands } from './devServers.ts';

/** Stage 58: which pages a change can be seen on. Only what is clearly visible counts, so work with nothing to see never
 *  gets a preview from the app by itself; the Manager may still show one. */

/** Folders whose files are never a page of the work: hidden, installed, built, or tests. */
const SKIP = /(?:^|\/)(?:\.[^/]*|node_modules|dist|build|out|coverage|vendor|tests?|__tests__|__mocks__|e2e|cypress|fixtures|playwright-report|storybook-static)(?:\/|$)/i;
const HTML = /\.html?$/i;
/** Files a page is made of, besides its HTML. */
const ASSET = /\.(?:css|js|mjs|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|mp4|webm)$/i;
const FRAMEWORKS = ['next', 'nuxt', 'astro', 'gatsby', '@sveltejs/kit', 'vite', 'react-scripts', '@remix-run/dev', '@react-router/dev', '@angular/cli', '@vue/cli-service', 'parcel', 'webpack-dev-server', '@11ty/eleventy', '@rsbuild/core', 'vitepress', '@docusaurus/core'];
/** What a framework draws. Plain scripts count only where pages live, and never when they are the server's or a test's. */
const UI = /\.(?:tsx|jsx|vue|svelte|astro|css|scss|sass|less|mdx)$/i;
const PICTURE = /^(?:public|src|app|assets|static|components|pages)\/.*\.(?:svg|png|jpe?g|gif|webp|avif|woff2?)$/i;
const SCRIPT = /^(?:src|app|pages|components|lib)\/.*\.(?:ts|js|mjs)$/i;
const NOT_UI = /(?:^|\/)(?:api|server|scripts?|migrations?|mocks?)\/|\.(?:test|spec|stories|config|d)\.[a-z]+$|(?:^|\/)(?:middleware|route|\+server)\.[a-z]+$/i;

/** The web framework a project with a dev server is built on, or null. */
export function webFramework(cwd: string): string | null {
  if (!devCommands(cwd).some((c) => !c.url)) return null;
  try {
    const pkg = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')) as { dependencies?: object; devDependencies?: object };
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    return FRAMEWORKS.find((f) => f in deps) ?? null;
  } catch { return null; }
}

const slash = (p: string) => p.split(sep).join('/');

/** "site/index.html" → "/site/", "about.html" → "/about.html". */
const htmlPath = (file: string) => `/${file}`.replace(/\/index\.html?$/i, '/');

/** The address a framework gives a page file, or null when the file isn't a page of its own (or takes a parameter). */
export function routeOf(file: string, framework: string | null): string | null {
  const tidy = (route: string) => {
    const parts = route.split('/').filter((s) => s && !/^\(.*\)$/.test(s));
    if (parts.some((s) => /^[_@]|[[\]]|^\(/.test(s)) || parts[0] === 'api') return null;
    if (parts.at(-1) === 'index') parts.pop();
    return `/${parts.join('/')}`;
  };
  if (HTML.test(file)) return htmlPath(file.replace(/^(?:public|static)\//, ''));
  if (framework === 'next') {
    const app = /^(?:src\/)?app\/(?:(.*)\/)?page\.[jt]sx?$/.exec(file);
    if (app) return tidy(app[1] ?? '');
  }
  if (framework === '@sveltejs/kit') {
    const kit = /^src\/routes\/(?:(.*)\/)?\+page\.svelte$/.exec(file);
    if (kit) return tidy(kit[1] ?? '');
  }
  if (framework && ['next', 'nuxt', 'astro', 'gatsby'].includes(framework)) {
    const page = /^(?:src\/|app\/)?pages\/(.+)\.(?:tsx|jsx|ts|js|vue|astro|mdx?)$/.exec(file);
    if (page) return tidy(page[1]);
  }
  return null;
}

/** HTML files in the folder, nearest the top first. */
function htmlFiles(cwd: string): string[] {
  const out: string[] = [];
  const queue = [''];
  let seen = 0;
  for (const dir of queue) {
    let entries;
    try { entries = readdirSync(join(cwd, dir), { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const path = dir ? `${dir}/${e.name}` : e.name;
      if (++seen > 4000) return out;
      if (SKIP.test(path) || e.isSymbolicLink()) continue;
      if (e.isDirectory()) { if (path.split('/').length < 6) queue.push(path); } else if (HTML.test(e.name)) out.push(path);
    }
  }
  return out;
}

const depth = (p: string) => p.split('/').filter(Boolean).length;
const first = (paths: string[]) => [...new Set(paths)].sort((a, b) => depth(a) - depth(b)).slice(0, PREVIEW_PAGES_MAX).map(encodePath);

/** The addresses of up to three pages the changed files (relative to `cwd`) can be seen on. Empty: nothing visible changed. */
export function visiblePages(cwd: string, changed: string[]): string[] {
  const files = changed.map(slash).filter((f) => !SKIP.test(f));
  const framework = webFramework(cwd);
  if (framework) {
    const ui = files.filter((f) => !NOT_UI.test(f) && (HTML.test(f) || UI.test(f) || PICTURE.test(f) || SCRIPT.test(f)));
    if (!ui.length) return [];
    const pages = first(ui.filter((f) => existsSync(join(cwd, f))).flatMap((f) => routeOf(f, framework) ?? []));
    return pages.length ? pages : ['/'];
  }
  const pages = files.filter((f) => HTML.test(f) && existsSync(join(cwd, f)));
  // A style, script or picture shows on the pages that name it.
  const assets = files.filter((f) => ASSET.test(f)).map((f) => basename(f));
  if (assets.length) {
    for (const page of htmlFiles(cwd).slice(0, 200)) {
      if (pages.includes(page)) continue;
      try {
        if (statSync(join(cwd, page)).size > 500_000) continue;
        const text = readFileSync(join(cwd, page), 'utf8');
        if (assets.some((name) => text.includes(name))) pages.push(page);
      } catch { /* gone */ }
    }
  }
  return first(pages.map(htmlPath));
}

/** The address the Manager means by a page: a file in the folder ("about.html", "app/pricing/page.tsx"), an address in the
 *  app ("/pricing", also written with its localhost part), or nothing for the home page. Throws on another website. */
export function pageAddress(page: string | undefined, cwd: string): string {
  let p = (page ?? '').trim();
  if (!p || p === '.' || p === './') return '/';
  if (/^https?:/i.test(p)) {
    const u = new URL(p);
    if (!/^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)) throw new Error(`${p} is another website. Name a page of this project.`);
    return u.pathname + u.search;
  }
  if (isAbsolute(p) && p.startsWith(cwd + sep)) p = slash(relative(cwd, p));
  const file = p.replace(/^\.?\//, '');
  if (extname(file) && (existsSync(join(cwd, file)) || !p.startsWith('/'))) return encodePath(routeOf(file, webFramework(cwd)) ?? (HTML.test(file) ? htmlPath(file) : '/'));
  const u = new URL(`/${file}`, 'http://localhost');
  return u.pathname + u.search;
}

/** A file path as a URL's path: "my page.html" → "my%20page.html". */
export const encodePath = (path: string): string => new URL(path.split('/').map((s) => encodeURIComponent(s)).join('/') || '/', 'http://localhost').pathname;
