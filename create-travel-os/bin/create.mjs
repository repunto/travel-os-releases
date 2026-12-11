#!/usr/bin/env node

/**
 * Repunto Travel-OS — Official Project Scaffolder
 *
 * Usage:
 *   npx create-travel-os <project-directory> [--yes] [--name="Agency Name"] [--domain="https://agency.example.com"] [--whatsapp="999000100200"] [--currency="USD"] [--template=blank|classic]
 *   node packages/create-travel-os/bin/create.mjs <project-directory> --yes
 */

import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { buildHostingTemplateFiles } from './hostingTemplates.mjs';
import { verifyTarballAgainstSignedSums } from './releaseSignature.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_OPTIONS = Object.freeze({
  name: 'Horizon Journeys',
  legalName: 'Horizon Journeys Ltd.',
  domain: 'https://agency.example.com',
  taxId: 'REG-2026-001',
  whatsapp: '999000100200',
  currency: 'USD',
  preset: 'neutral',
  deposit: 30,
  template: 'blank',
  licenseKey: '',
  consoleUrl: 'https://travelos.repunto.com',
  allowCustomSource: false,
});

const FAVICON_FILES = ['favicon.ico', 'favicon-32x32.png', 'icon-192.png', 'apple-touch-icon.png'];

function resolveKernelVersion() {
  const travelOsPkgPath = path.resolve(__dirname, '../../travel-os/package.json');
  if (fs.existsSync(travelOsPkgPath)) {
    try {
      const travelOsPkg = JSON.parse(fs.readFileSync(travelOsPkgPath, 'utf8'));
      if (travelOsPkg.version) return travelOsPkg.version;
    } catch {}
  }
  try {
    const pkgJson = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    if (pkgJson.version) return pkgJson.version;
  } catch {}
  return '3.0.0';
}
const KERNEL_VERSION = resolveKernelVersion();

function parseArgs() {
  const args = process.argv.slice(2);
  let targetDir = null;
  let yes = false;
  const options = { ...DEFAULT_OPTIONS };

  for (const arg of args) {
    if (arg === '--yes' || arg === '-y') {
      yes = true;
    } else if (arg.startsWith('--name=')) {
      options.name = arg.slice('--name='.length);
    } else if (arg.startsWith('--legalName=')) {
      options.legalName = arg.slice('--legalName='.length);
    } else if (arg.startsWith('--domain=')) {
      options.domain = arg.slice('--domain='.length);
    } else if (arg.startsWith('--taxId=')) {
      options.taxId = arg.slice('--taxId='.length);
    } else if (arg.startsWith('--whatsapp=')) {
      options.whatsapp = arg.slice('--whatsapp='.length).replace(/\D/g, '');
    } else if (arg.startsWith('--currency=')) {
      options.currency = arg.slice('--currency='.length).toUpperCase();
    } else if (arg.startsWith('--preset=')) {
      options.preset = arg.slice('--preset='.length);
    } else if (arg.startsWith('--template=')) {
      options.template = arg.slice('--template='.length);
    } else if (arg.startsWith('--license-key=')) {
      options.licenseKey = arg.slice('--license-key='.length);
    } else if (arg.startsWith('--console-url=')) {
      options.consoleUrl = arg.slice('--console-url='.length);
    } else if (arg === '--allow-custom-source') {
      options.allowCustomSource = true;
    } else if (arg.startsWith('--deposit=')) {
      const parsed = Number(arg.slice('--deposit='.length));
      if (!Number.isFinite(parsed) || parsed < 10 || parsed > 100) {
        throw new Error(`Invalid --deposit value "${arg.slice('--deposit='.length)}" (expected number between 10 and 100).`);
      }
      options.deposit = Math.round(parsed);
    } else if (!arg.startsWith('--') && !targetDir) {
      targetDir = arg;
    }
  }

  return { targetDir: targetDir || 'travel-os-starter', yes, options };
}

function findKernelTarball(version) {
  const candidates = [
    path.resolve(__dirname, `../../travel-os/repunto-travel-os-${version}.tgz`),
    path.resolve(__dirname, `../../../repunto-travel-os-${version}.tgz`),
    path.resolve(__dirname, `../vendor/repunto-travel-os-${version}.tgz`),
    path.resolve(process.cwd(), `repunto-travel-os-${version}.tgz`),
    path.resolve(process.cwd(), `packages/travel-os/repunto-travel-os-${version}.tgz`),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }

  const searchDirs = [
    path.resolve(__dirname, '../../travel-os'),
    path.resolve(__dirname, '../../..'),
    process.cwd(),
  ];
  for (const d of searchDirs) {
    if (fs.existsSync(d)) {
      const parseTarballVer = (fname) => {
        const m = fname.match(/repunto-travel-os-(\d+)\.(\d+)\.(\d+)/);
        return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
      };
      const files = fs
        .readdirSync(d)
        .filter((f) => f.startsWith('repunto-travel-os-') && f.endsWith('.tgz'))
        .sort((a, b) => {
          const va = parseTarballVer(a);
          const vb = parseTarballVer(b);
          return va[0] - vb[0] || va[1] - vb[1] || va[2] - vb[2] || a.localeCompare(b);
        });
      if (files.length > 0) {
        return path.join(d, files[files.length - 1]);
      }
    }
  }

  const pkgDir = path.resolve(__dirname, '../../travel-os');
  if (fs.existsSync(path.join(pkgDir, 'package.json'))) {
    try {
      execSync('npm pack', { cwd: pkgDir, stdio: 'ignore' });
      const tarball = path.join(pkgDir, `repunto-travel-os-${version}.tgz`);
      if (fs.existsSync(tarball)) return tarball;
    } catch {}
  }

  return null;
}

function copyStarterFavicons(publicDir) {
  fs.mkdirSync(publicDir, { recursive: true });
  const assetDirs = [
    path.resolve(__dirname, '../assets/public'),
    path.resolve(__dirname, '../../../public'),
  ];
  // Minimal 1x1 transparent PNG fallback only when running outside monorepo/bundled assets
  const minimalPng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    'base64'
  );

  for (const file of FAVICON_FILES) {
    const dest = path.join(publicDir, file);
    const src = assetDirs.map((dir) => path.join(dir, file)).find((candidate) => fs.existsSync(candidate));
    if (src) {
      fs.copyFileSync(src, dest);
    } else {
      fs.writeFileSync(dest, minimalPng);
    }
  }
}

function formatInternationalDisplay(digits) {
  const clean = String(digits || '').replace(/\D/g, '') || DEFAULT_OPTIONS.whatsapp;
  if (clean.length <= 4) return `+${clean}`;
  return `+${clean.slice(0, 3)} ${clean.slice(3)}`;
}

function buildStarterI18nTs(agencyName) {
  return `export type StarterLocale = 'en' | 'es';

export const STARTER_COPY = {
  en: {
    agencyName: ${JSON.stringify(agencyName)},
    heroTag: 'Travel-OS Headless Starter',
    heroTitle: 'Direct Booking. Open Architecture.',
    heroSubtitle:
      'Bilingual destination-neutral starter built with @repunto/travel-os. Replace layouts freely while keeping checkout, Studio, and AI discovery wired cleanly.',
    studioLink: 'Travel-OS Studio',
    switchLabel: 'ES',
    switchHref: '/es',
    fromLabel: 'From',
    bookDeposit: (pct: number) => \`Reserve (\${pct}% deposit)\`,
    backToCatalog: 'Back to catalog',
    travelerRate: 'Per traveler rate',
    depositToday: 'Deposit today',
    balanceDue: 'Remaining balance',
    forTravelers: (n: number) => \`(\${n} travelers)\`,
    reserveWithDeposit: (pct: number) => \`Reserve with \${pct}% Deposit\`,
    daysUnit: 'Days',
    defaultRegion: 'Coastal Route',
    tourDetailsLink: 'View itinerary',
  },
  es: {
    agencyName: ${JSON.stringify(agencyName)},
    heroTag: 'Plantilla Neutral Travel-OS',
    heroTitle: 'Reserva Directa. Diseño Libre.',
    heroSubtitle:
      'Plantilla bilingüe neutral sobre @repunto/travel-os. Maqueta con tu propio diseño manteniendo checkout, Studio y visibilidad para IA listos desde el primer día.',
    studioLink: 'Travel-OS Studio',
    switchLabel: 'EN',
    switchHref: '/',
    fromLabel: 'Desde',
    bookDeposit: (pct: number) => \`Reservar (\${pct}% seña)\`,
    backToCatalog: 'Volver al catálogo',
    travelerRate: 'Tarifa por viajero',
    depositToday: 'Seña hoy',
    balanceDue: 'Saldo restante',
    forTravelers: (n: number) => \`(\${n} viajeros)\`,
    reserveWithDeposit: (pct: number) => \`Reservar con \${pct}% de Seña\`,
    daysUnit: 'Días',
    defaultRegion: 'Ruta Costera',
    tourDetailsLink: 'Ver itinerario',
  },
} as const;

export function tourPath(locale: StarterLocale, slug: string): string {
  return locale === 'es' ? \`/es/tours/\${slug}\` : \`/tours/\${slug}\`;
}

export function safeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\\\u003c')
    .replace(/>/g, '\\\\u003e')
    .replace(/&/g, '\\\\u0026');
}
`;
}

function buildStarterShellComponent() {
  return `---
import '../styles/global.css';
import { STARTER_COPY, type StarterLocale } from '../lib/i18n';

interface Props {
  locale: StarterLocale;
  title: string;
  switchHref?: string;
}

const { locale, title, switchHref } = Astro.props;
const copy = STARTER_COPY[locale];
const homeHref = locale === 'es' ? '/es' : '/';
const toggleHref = switchHref || copy.switchHref;
---

<header class="border-b border-stone-800/80 px-6 py-4 flex items-center justify-between max-w-6xl mx-auto">
  <a href={homeHref} class="flex items-center gap-3">
    <span class="w-2.5 h-2.5 rounded-full bg-teal-400"></span>
    <span class="text-lg font-bold tracking-tight text-white">{title}</span>
  </a>
  <div class="flex items-center gap-2.5">
    <a
      href={toggleHref}
      hreflang={locale === 'es' ? 'en' : 'es'}
      class="text-xs font-mono text-stone-300 hover:text-white px-2.5 py-1.5 rounded-lg border border-stone-800 hover:border-stone-700"
    >
      {copy.switchLabel}
    </a>
    <a
      href="/admin"
      class="text-xs text-stone-400 hover:text-white transition px-3 py-1.5 rounded-lg border border-stone-800 hover:border-stone-700 font-mono"
    >
      {copy.studioLink} &rarr;
    </a>
  </div>
</header>
<slot />
`;
}

function buildClassicWidgetWrapper() {
  return `"use client";

import { TravelOSProvider, CurrencyProvider } from '@repunto/travel-os/react';
import { TourBookingWidget } from '@repunto/travel-os/components';
import type { Tour } from '@repunto/travel-os/types';

interface Props {
  tour: Tour;
  locale?: 'en' | 'es';
}

export default function ClassicBookingCard({ tour, locale = 'en' }: Props) {
  return (
    <TravelOSProvider theme="neutral" asChild>
      <CurrencyProvider>
        <TourBookingWidget tour={tour} locale={locale} />
      </CurrencyProvider>
    </TravelOSProvider>
  );
}
`;
}

function buildHomePageAstro(locale, template) {
  const isClassic = template === 'classic';
  const prefix = locale === 'es' ? '../..' : '..';
  const tourImportPrefix = locale === 'es' ? '../../lib/i18n' : '../lib/i18n';
  const shellImportPrefix = locale === 'es' ? '../../components/StarterShell.astro' : '../components/StarterShell.astro';
  const actionImport = isClassic
    ? `import ClassicBookingCard from '${prefix}/components/ClassicBookingCard';\n// Uses TourBookingWidget inside ClassicBookingCard`
    : `import { BookingTrigger } from '@repunto/travel-os/headless';`;

  return `---
// Travel-OS Headless Starter
import { getCollection } from 'astro:content';
${actionImport}
import { AnalyticsHead, AnalyticsRuntime } from '@repunto/travel-os/components';
import { getEffectiveThemeCss, getEffectiveModules, getEffectiveAnalyticsHead } from '@repunto/travel-os/server';
import StarterShell from '${shellImportPrefix}';
import { STARTER_COPY, tourPath } from '${tourImportPrefix}';

const locale = '${locale}' as const;
const copy = STARTER_COPY[locale];
const themeCss = await getEffectiveThemeCss();
const effectiveModules = await getEffectiveModules();
const analyticsHead = await getEffectiveAnalyticsHead(Astro.isPrerendered ? { url: Astro.url } : Astro.request);

const tours = await getCollection('tours');
---

<!doctype html>
<html lang={locale}>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{copy.agencyName}</title>
    <link rel="icon" href="/favicon.ico" sizes="any" />
    <link rel="icon" href="/favicon-32x32.png" type="image/png" sizes="32x32" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <meta name="travel-os-modules" content={JSON.stringify(effectiveModules)} />
    <AnalyticsHead head={analyticsHead} />
    <style set:html={themeCss}></style>
  </head>
  <body class="bg-stone-950 text-stone-100 min-h-screen font-sans antialiased">
    <StarterShell locale={locale} title={copy.agencyName}>
      <main class="max-w-6xl mx-auto px-6 py-12 space-y-12">
        <section class="max-w-2xl space-y-3">
          <span class="text-xs font-mono text-teal-400 uppercase tracking-widest">{copy.heroTag}</span>
          <h1 class="text-4xl font-extrabold text-white tracking-tight">{copy.heroTitle}</h1>
          <p class="text-stone-400 text-sm leading-relaxed">{copy.heroSubtitle}</p>
        </section>

        <section class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {tours.map((entry: any) => {
            const tour = entry.data;
            const tourSlug = tour.slug || entry.id;
            const startingPrice = tour.pricing?.startingPrice ?? tour.pricing?.groupPrice ?? 85;
            const tourCurrency = tour.pricing?.currency || 'USD';
            return (
              <article class="p-6 rounded-2xl bg-stone-900/70 border border-stone-800 flex flex-col justify-between gap-6">
                <div class="space-y-2">
                  <span class="text-[11px] font-mono uppercase text-teal-400 tracking-wider">
                    {tour.regionLabel || tour.region || copy.defaultRegion} &bull; {tour.durationDays} {copy.daysUnit}
                  </span>
                  <h2 class="text-xl font-bold text-white">
                    <a href={tourPath(locale, tourSlug)} class="hover:text-teal-300 transition">
                      {tour.title}
                    </a>
                  </h2>
                  <p class="text-stone-400 text-xs line-clamp-3 leading-relaxed">{tour.summary}</p>
                </div>

                ${
                  isClassic
                    ? `<div class="space-y-3">
                  <div class="flex items-baseline justify-between">
                    <span class="text-lg font-bold text-white font-mono">{startingPrice} {tourCurrency}</span>
                    <a href={tourPath(locale, tourSlug)} class="text-xs text-teal-300 hover:underline">{copy.tourDetailsLink} &rarr;</a>
                  </div>
                  <ClassicBookingCard client:load tour={tour as any} locale={locale} />
                </div>`
                    : `<div class="pt-4 border-t border-stone-800 flex items-center justify-between gap-3">
                  <div>
                    <span class="text-[10px] uppercase text-stone-500 font-mono">{copy.fromLabel}</span>
                    <p class="text-lg font-bold text-white font-mono">
                      {startingPrice} <span class="text-xs text-stone-400 font-sans font-normal">{tourCurrency}</span>
                    </p>
                  </div>
                  <BookingTrigger client:load tour={tour} travelers={2}>
                    <button class="bg-teal-500 hover:bg-teal-400 text-stone-950 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer">
                      {copy.bookDeposit(tour.pricing?.depositPercent ?? 30)}
                    </button>
                  </BookingTrigger>
                </div>`
                }
              </article>
            );
          })}
        </section>
      </main>
    </StarterShell>
    <AnalyticsRuntime client:load config={analyticsHead.clientConfig} />
  </body>
</html>
`;
}

function buildTourPageAstro(locale, template) {
  const isClassic = template === 'classic';
  const depth = locale === 'es' ? '../../..' : '../..';
  const headlessImports = isClassic
    ? `import { generateTouristTripSchema } from '@repunto/travel-os/headless';\nimport ClassicBookingCard from '${depth}/components/ClassicBookingCard';`
    : `import { BookingTrigger, calculateDepositBreakdown, generateTouristTripSchema } from '@repunto/travel-os/headless';`;
  const pricingSetup = isClassic
    ? ''
    : `\nconst priceValue = tour.pricing?.startingPrice ?? tour.pricing?.groupPrice ?? 85;\nconst tourCurrency = tour.pricing?.currency || 'USD';\nconst depositPercent = tour.pricing?.depositPercent ?? 30;\nconst breakdown = calculateDepositBreakdown(priceValue, 2, depositPercent);`;

  return `---
// Travel-OS Headless Starter
import { getCollection } from 'astro:content';
${headlessImports}
import { AnalyticsHead, AnalyticsRuntime } from '@repunto/travel-os/components';
import { getEffectiveThemeCss, getEffectiveModules, getEffectiveAnalyticsHead } from '@repunto/travel-os/server';
import StarterShell from '${depth}/components/StarterShell.astro';
import { STARTER_COPY, tourPath, safeJsonLd } from '${depth}/lib/i18n';

export async function getStaticPaths() {
  const tours = await getCollection('tours');
  return tours.map((entry: any) => ({
    params: { slug: entry.data.slug || entry.id },
    props: { tour: entry.data, slug: entry.data.slug || entry.id },
  }));
}

const locale: 'en' | 'es' = '${locale}';
const copy = STARTER_COPY[locale];
const { tour, slug } = Astro.props as any;
const themeCss = await getEffectiveThemeCss();
const effectiveModules = await getEffectiveModules();
const analyticsHead = await getEffectiveAnalyticsHead(Astro.isPrerendered ? { url: Astro.url } : Astro.request);${pricingSetup}
const schemaLd = generateTouristTripSchema(tour);
const altLocaleHref = tourPath('${locale === 'en' ? 'es' : 'en'}', slug);
---

<!doctype html>
<html lang={locale}>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{tour.title} &bull; {copy.agencyName}</title>
    <link rel="icon" href="/favicon.ico" sizes="any" />
    <meta name="travel-os-modules" content={JSON.stringify(effectiveModules)} />
    <AnalyticsHead head={analyticsHead} />
    <style set:html={themeCss}></style>
    <script type="application/ld+json" set:html={safeJsonLd(schemaLd)} />
  </head>
  <body class="bg-stone-950 text-stone-100 min-h-screen font-sans antialiased">
    <StarterShell locale={locale} title={copy.agencyName} switchHref={altLocaleHref}>
      <main class="max-w-4xl mx-auto px-6 py-12 space-y-8">
        <a href="${locale === 'es' ? '/es' : '/'}" class="text-xs text-teal-400 hover:underline inline-flex items-center gap-1 font-mono">
          &larr; {copy.backToCatalog}
        </a>

        <header class="space-y-3">
          <span class="text-xs font-mono uppercase text-teal-400 tracking-wider">
            {tour.difficulty || 'moderate'} &bull; {tour.durationDays} {copy.daysUnit}
          </span>
          <h1 class="text-3xl md:text-5xl font-extrabold text-white">{tour.title}</h1>
          <p class="text-stone-300 text-base leading-relaxed">{tour.summary}</p>
        </header>

        ${
          isClassic
            ? `<div class="max-w-md">
          <ClassicBookingCard client:load tour={tour as any} locale={locale} />
        </div>`
            : `<div class="p-6 rounded-2xl bg-stone-900 border border-stone-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <span class="text-xs text-stone-400 uppercase font-mono">{copy.travelerRate}</span>
            <p class="text-3xl font-extrabold text-white font-mono mt-1">
              {priceValue} <span class="text-xs text-stone-400 font-sans font-normal">{tourCurrency}</span>
            </p>
            <p class="text-xs text-stone-400 mt-1">
              {copy.depositToday}: {breakdown.depositAmountUsd} {tourCurrency} {copy.forTravelers(2)} &bull; {copy.balanceDue}: {breakdown.balanceDueUsd} {tourCurrency}
            </p>
          </div>

          <BookingTrigger client:load tour={tour} travelers={2}>
            <button class="bg-teal-500 hover:bg-teal-400 text-stone-950 font-bold px-8 py-3.5 rounded-xl transition text-sm cursor-pointer">
              {copy.reserveWithDeposit(depositPercent)}
            </button>
          </BookingTrigger>
        </div>`
        }
      </main>
    </StarterShell>
    <AnalyticsRuntime client:load config={analyticsHead.clientConfig} />
  </body>
</html>
`;
}

export function normalizeDomainUrl(rawDomain) {
  const trimmed = String(rawDomain || '').trim();
  if (!trimmed) return DEFAULT_OPTIONS.domain;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = new URL(candidate);
  return parsed.origin;
}

export function scaffoldSatellite(targetPath, options = {}) {
  const resolvedTarget = path.resolve(process.cwd(), targetPath);
  const name = options.name || DEFAULT_OPTIONS.name;
  const legalName = options.legalName || `${name} Ltd.`;
  const domain = normalizeDomainUrl(options.domain || DEFAULT_OPTIONS.domain);
  const taxId = options.taxId || DEFAULT_OPTIONS.taxId;
  const whatsapp = (options.whatsapp || DEFAULT_OPTIONS.whatsapp).replace(/\D/g, '') || DEFAULT_OPTIONS.whatsapp;
  const currency = (options.currency || DEFAULT_OPTIONS.currency).toUpperCase();
  const preset = options.preset || DEFAULT_OPTIONS.preset;
  const deposit = options.deposit !== undefined ? Number(options.deposit) : DEFAULT_OPTIONS.deposit;
  if (!Number.isFinite(deposit) || deposit < 10 || deposit > 100) {
    throw new Error(`Invalid deposit "${deposit}": must be between 10 and 100.`);
  }
  const template = options.template || DEFAULT_OPTIONS.template;

  const parsedConsoleEnv = String(process.env.FLEET_CONSOLE_URL || '').trim();
  const baseConsoleUrl =
    options.consoleUrl && options.consoleUrl !== DEFAULT_OPTIONS.consoleUrl
      ? options.consoleUrl
      : parsedConsoleEnv || DEFAULT_OPTIONS.consoleUrl;
  options.consoleUrl = baseConsoleUrl;

  const tarballSource = options.tarballPath || findKernelTarball(KERNEL_VERSION);
  if (!tarballSource || !fs.existsSync(tarballSource)) {
    throw new Error(
      `Travel-OS kernel tarball repunto-travel-os-${KERNEL_VERSION}.tgz not found locally. Pass --license-key=<KEY> to download from Console or run "npm pack" in packages/travel-os.`
    );
  }

  if (fs.existsSync(resolvedTarget)) {
    const files = fs.readdirSync(resolvedTarget);
    if (files.length > 0) {
      throw new Error(`Target directory "${resolvedTarget}" already exists and is not empty.`);
    }
  } else {
    fs.mkdirSync(resolvedTarget, { recursive: true });
  }

  // 1. Starter directories
  for (const dir of [
    'src/content/tours',
    'src/content/destinations',
    'src/content/blog',
    'src/components',
    'src/lib',
    'src/pages/tours',
    'src/pages/es/tours',
    'src/styles',
    'public',
    '.github/workflows',
  ]) {
    fs.mkdirSync(path.join(resolvedTarget, dir), { recursive: true });
  }

  // 2. Neutral bilingual sample tours with canonical pricing fields only
  const sampleTours = [
    {
      id: 'coastal-harbor-walk',
      slug: 'coastal-harbor-walk',
      title: `${name} Coastal Harbor & Lighthouse Walk`,
      tagline: 'Small-group waterfront promenade walk with regional tastings',
      summary: 'Guided morning route along harbor boardwalks, maritime workshops, and oceanfront viewpoints.',
      region: 'north-coast',
      regionLabel: 'North Coast',
      modality: 'both',
      durationDays: 1,
      durationNights: 0,
      durationString: '4 Hours',
      groupSizeString: 'Max 12 Guests',
      difficulty: 'easy',
      maxAltitudeMeters: 0,
      maxAltitudeFeet: 0,
      bestSeason: 'Year-round',
      departureFrequency: 'Daily at 09:00',
      meetingPoint: 'Harborview Clock Pavilion',
      heroImage: '/images/tour-sample.svg',
      heroImageAlt: 'Scenic waterfront promenade and harbor lighthouse illustration',
      pricing: {
        currency,
        startingPrice: 85,
        groupPrice: 85,
        privatePrice: 145,
        depositPercent: deposit,
        addons: [],
      },
      itinerary: [
        { day: 1, title: 'Waterfront Promenade & Old Pier', description: 'Guided coastal stroll ending at the artisan market.' },
      ],
    },
    {
      id: 'travesia-mirador-costero',
      slug: 'travesia-mirador-costero',
      title: 'Travesía de Bahía y Mirador Costero',
      tagline: 'Recorrido panorámico por calas tranquilas y senderos de acantilado',
      summary: 'Experiencia guiada en español o inglés por bahías protegidas con parada gastronómica local.',
      region: 'azure-bay',
      regionLabel: 'Bahía Azul',
      modality: 'both',
      durationDays: 1,
      durationNights: 0,
      durationString: 'Medio día',
      groupSizeString: 'Máx. 10 viajeros',
      difficulty: 'moderate',
      maxAltitudeMeters: 0,
      maxAltitudeFeet: 0,
      bestSeason: 'Mayo a octubre',
      departureFrequency: 'Salidas diarias',
      meetingPoint: 'Muelle Principal Sector B',
      heroImage: '/images/tour-sample.svg',
      heroImageAlt: 'Ilustración de bahía tranquila y sendero costero',
      pricing: {
        currency,
        startingPrice: 110,
        groupPrice: 110,
        privatePrice: 190,
        depositPercent: deposit,
        addons: [],
      },
      itinerary: [
        { day: 1, title: 'Sendero de Faros y Calas', description: 'Caminata suave y mirador costero al atardecer.' },
      ],
    },
  ];
  for (const tour of sampleTours) {
    fs.writeFileSync(
      path.join(resolvedTarget, 'src/content/tours', `${tour.slug}.json`),
      JSON.stringify(tour, null, 2) + '\n'
    );
  }

  // 3. Global styles, schema config, TypeScript config
  const cssContent = template === 'classic'
    ? '@import "tailwindcss";\n@import "@repunto/travel-os/styles/source.css";\n'
    : '@import "tailwindcss";\n';
  fs.writeFileSync(path.join(resolvedTarget, 'src/styles/global.css'), cssContent);

  fs.writeFileSync(
    path.join(resolvedTarget, 'src/content.config.ts'),
    `import { defineTravelOSCollections } from '@repunto/travel-os/schemas';\n\nexport const collections = defineTravelOSCollections();\n`
  );

  fs.writeFileSync(
    path.join(resolvedTarget, 'tsconfig.json'),
    JSON.stringify({ extends: 'astro/tsconfigs/strict', compilerOptions: { noUnusedLocals: true, noUnusedParameters: true } }, null, 2) + '\n'
  );

  // 4. Shared i18n, UI shell, and bilingual pages (EN default + ES)
  fs.writeFileSync(path.join(resolvedTarget, 'src/lib/i18n.ts'), buildStarterI18nTs(name));
  fs.writeFileSync(path.join(resolvedTarget, 'src/components/StarterShell.astro'), buildStarterShellComponent());
  if (template === 'classic') {
    fs.writeFileSync(path.join(resolvedTarget, 'src/components/ClassicBookingCard.tsx'), buildClassicWidgetWrapper());
  }

  fs.writeFileSync(path.join(resolvedTarget, 'src/pages/index.astro'), buildHomePageAstro('en', template));
  fs.writeFileSync(path.join(resolvedTarget, 'src/pages/es/index.astro'), buildHomePageAstro('es', template));
  fs.writeFileSync(path.join(resolvedTarget, 'src/pages/tours/[slug].astro'), buildTourPageAstro('en', template));
  fs.writeFileSync(path.join(resolvedTarget, 'src/pages/es/tours/[slug].astro'), buildTourPageAstro('es', template));

  // 5. Public favicons, sample illustration, and robots.txt
  copyStarterFavicons(path.join(resolvedTarget, 'public'));
  fs.mkdirSync(path.join(resolvedTarget, 'public/images'), { recursive: true });
  fs.writeFileSync(
    path.join(resolvedTarget, 'public/images/tour-sample.svg'),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500" role="img" aria-label="Coastal horizon">\n  <defs>\n    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">\n      <stop offset="0%" stop-color="#0f766e"/>\n      <stop offset="100%" stop-color="#0c4a6e"/>\n    </linearGradient>\n  </defs>\n  <rect width="800" height="500" fill="url(#sky)"/>\n  <circle cx="620" cy="130" r="46" fill="#fef3c7" opacity="0.9"/>\n  <path d="M0 340 Q220 270 460 330 T800 310 L800 500 L0 500 Z" fill="#134e4a"/>\n  <path d="M0 400 Q260 365 520 405 T800 390 L800 500 L0 500 Z" fill="#0f172a"/>\n</svg>\n`
  );
  fs.writeFileSync(
    path.join(resolvedTarget, 'public/robots.txt'),
    `User-agent: *\nAllow: /\nDisallow: /admin/\nDisallow: /api/\n`
  );

  // 6. Update workflow template (T5.3)
  const workflowTemplatePath = path.resolve(__dirname, '../templates/travel-os-update.yml');
  const workflowContent = fs.readFileSync(workflowTemplatePath, 'utf8');
  fs.writeFileSync(
    path.join(resolvedTarget, '.github/workflows/travel-os-update.yml'),
    workflowContent,
    'utf8'
  );

  // 6b. Universal hosting templates under deploy/ (T8.4)
  const appSlug = path.basename(resolvedTarget).toLowerCase().replace(/[^a-z0-9-_]/g, '-') || 'travel-os-site';
  const hostingFiles = buildHostingTemplateFiles({
    target: 'all',
    siteUrl: domain,
    port: 4321,
    appName: appSlug,
  });
  for (const [relPath, content] of Object.entries(hostingFiles)) {
    const absPath = path.join(resolvedTarget, 'deploy', relPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, content, 'utf8');
  }

  // 7. Copy kernel tarball to vendor/
  const vendorDir = path.join(resolvedTarget, 'vendor');
  fs.mkdirSync(vendorDir, { recursive: true });
  const tarballFileName = path.basename(tarballSource);
  const tarVerMatch = /^repunto-travel-os-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\.tgz$/i.exec(tarballFileName);
  const effectiveVersion = tarVerMatch ? tarVerMatch[1] : KERNEL_VERSION;
  fs.copyFileSync(tarballSource, path.join(vendorDir, tarballFileName));

  // 8. package.json
  const pkgContent = {
    name: path.basename(resolvedTarget).toLowerCase().replace(/[^a-z0-9-_]/g, '-') || 'travel-os-starter',
    version: '1.0.0',
    private: true,
    type: 'module',
    scripts: {
      dev: 'astro dev',
      start: 'astro dev',
      build: 'astro build',
      preview: 'astro preview',
      check: 'astro check',
      'travel-os': 'travel-os',
      'update:travel-os': 'travel-os update',
      'update:travelos': 'travel-os update',
      'update:full': 'travel-os update --full',
      'update:deploy': 'travel-os update --full --deploy',
      doctor: 'travel-os doctor',
      smoke: 'travel-os smoke',
    },
    dependencies: {
      '@astrojs/check': '^0.9.4',
      '@astrojs/node': '~11.1.12',
      '@astrojs/react': '^7.1.8',
      '@repunto/travel-os': `file:vendor/${tarballFileName}`,
      '@tailwindcss/vite': '^4.0.9',
      astro: '^7.4.11',
      react: '^19.3.1',
      'react-dom': '^19.3.1',
      tailwindcss: '^4.0.9',
      typescript: '^5.7.3',
    },
  };
  fs.writeFileSync(path.join(resolvedTarget, 'package.json'), JSON.stringify(pkgContent, null, 2) + '\n');

  // 9. astro.config.mjs integrating travelOS({ config })
  const astroConfig = `import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { travelOS } from '@repunto/travel-os';
import config from './repunto.config.ts';

export default defineConfig({
  site: config.agency.url,
  output: 'static',
  adapter: node({ mode: 'standalone' }),
  integrations: [react(), travelOS({ config })],
  vite: {
    plugins: [tailwindcss()],
  },
});
`;
  fs.writeFileSync(path.join(resolvedTarget, 'astro.config.mjs'), astroConfig);

  // 10. repunto.config.ts using neutral global config with destination modules OFF
  const domainHost = new URL(domain).hostname;
  const supportedCurrencies = Array.from(new Set([currency, 'USD', 'EUR', 'GBP', 'CAD']));
  const repuntoConfig = `import { defineTravelOSConfig } from '@repunto/travel-os/config';

export default defineTravelOSConfig({
  agency: {
    name: ${JSON.stringify(name)},
    tagline: 'Curated Small-Group & Private Expeditions',
    legalName: ${JSON.stringify(legalName)},
    defaultLocale: 'en',
    timezone: 'UTC',
    url: ${JSON.stringify(domain)},
    logoUrl: '/icon-192.png',
    emblemUrl: '/favicon-32x32.png',
    taxId: ${JSON.stringify(taxId)},
    licenseNumber: 'OP-2026-001',
    foundingYear: new Date().getFullYear(),
    headquarters: {
      address: '100 Harborfront Way',
      city: 'Harborview',
      region: 'North Coast',
      country: 'International',
      countryCode: 'ZZ',
      postalCode: '00000',
      coordinates: { latitude: 0, longitude: 0 },
      altitudeMeters: 0,
    },
    contact: {
      primaryEmail: 'hello@' + ${JSON.stringify(domainHost)},
      operationsEmail: 'ops@' + ${JSON.stringify(domainHost)},
      phoneDisplay: ${JSON.stringify(formatInternationalDisplay(whatsapp))},
      phoneInternational: ${JSON.stringify(`+${whatsapp}`)},
      whatsappNumber: ${JSON.stringify(whatsapp)},
      officeHours: 'Mo-Su 09:00-18:00 UTC',
    },
    social: {},
    registries: [],
  },
  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'es'],
  },
  advisor: {
    name: 'Travel Specialist',
    role: 'Trip Designer',
    phone: ${JSON.stringify(`+${whatsapp}`)},
    whatsapp: ${JSON.stringify(whatsapp)},
    languages: ['en', 'es'],
  },
  theme: {
    preset: ${JSON.stringify(preset)},
    colors: {},
    typography: {},
  },
  modules: {
    destinationConditions: false,
    timedEntry: false,
    altitudeEngine: false,
    machuPicchuCircuits: false,
    tailorMadePlanner: false,
    checkoutMode: 'hybrid',
    stripeCheckout: true,
    depositPercentage: ${deposit},
    officialGuidesDirectory: false,
    fieldBriefingsBlog: true,
    multiCurrency: true,
    aiCopilot: true,
  },
  checkout: {
    currency: ${JSON.stringify(currency)},
    currencies: ${JSON.stringify(supportedCurrencies)},
    copy: {},
  },
  leads: {
    defaultLocale: 'en',
    nurture: {
      enabled: false,
    },
  },
  security: {
    allowedHosts: [${JSON.stringify(domainHost)}],
  },
  regions: [],
});
`;
  fs.writeFileSync(path.join(resolvedTarget, 'repunto.config.ts'), repuntoConfig);

  // 11. .env and .env.example
  const secNames = ['ADMIN_API_KEY', 'SESSION_SECRET', 'QUOTE_SIGNING_SECRET', 'UNSUBSCRIBE_SECRET', 'CRON_SECRET', 'TRAVEL_OS_VAULT_KEY'];
  const envLines = ['# Travel-OS Local Development Secrets', `SITE_URL="${domain}"`];
  const optLicenseKey = options.licenseKey ? String(options.licenseKey).trim() : '';
  if (optLicenseKey) {
    envLines.push(`TRAVEL_OS_LICENSE_KEY=${JSON.stringify(optLicenseKey)}`);
  }
  const optConsoleUrl = options.consoleUrl ? String(options.consoleUrl).trim().replace(/\/+$/, '') : '';
  if (optConsoleUrl && optConsoleUrl !== DEFAULT_OPTIONS.consoleUrl) {
    envLines.push(`FLEET_CONSOLE_URL=${JSON.stringify(optConsoleUrl)}`);
  }
  const exampleLines = ['# Travel-OS Environment Configuration Template', 'SITE_URL="https://example.com"', 'TRAVEL_OS_LICENSE_KEY=""'];
  for (const sName of secNames) {
    envLines.push(`${sName}="${crypto.randomBytes(32).toString('hex')}"`);
    exampleLines.push(`${sName}="replace_with_at_least_32_characters_secret"`);
  }
  fs.writeFileSync(path.join(resolvedTarget, '.env'), envLines.join('\n') + '\n');
  fs.writeFileSync(path.join(resolvedTarget, '.env.example'), exampleLines.join('\n') + '\n');

  // 12. .gitignore
  const gitignoreContent = `# Build output
dist/
.astro/

# Publisher rotation artifacts
.release-*/
dist.prev-*/

# Dependencies
node_modules/

# Environment
.env
.env.*
!.env.example

# Runtime data
data/
*.db
*.db-wal
*.db-shm
`;
  fs.writeFileSync(path.join(resolvedTarget, '.gitignore'), gitignoreContent);

  // 13. README.md
  const readme = `# ${name}

> Travel-OS Bilingual Direct-Booking Website (${template === 'classic' ? 'Classic' : 'Blank Canvas'} Starter)
> Powered by Astro 7, React 19 & @repunto/travel-os v${effectiveVersion}

## Architecture (EN default + ES)

- **English routes:** \`/\`, \`/tours/[slug]\`
- **Spanish routes:** \`/es\`, \`/es/tours/[slug]\`
- **Studio admin:** \`/admin\`
- **Direct Headless SDK (\`@repunto/travel-os/headless\`):**

\`\`\`astro
import { BookingTrigger, calculateDepositBreakdown, generateTouristTripSchema } from '@repunto/travel-os/headless';

<BookingTrigger client:load tour={tour} travelers={2}>
  <button>Reserve (${deposit}% deposit)</button>
</BookingTrigger>
\`\`\`

## Quickstart

\`\`\`bash
npm install
npm run dev
\`\`\`

## Build & Verification

\`\`\`bash
npm run build
npm run doctor
npm run smoke
\`\`\`
`;
  fs.writeFileSync(path.join(resolvedTarget, 'README.md'), readme);

  return { targetPath: resolvedTarget, name, version: effectiveVersion };
}

async function downloadConsoleTarballForCreate({
  consoleUrl = DEFAULT_OPTIONS.consoleUrl,
  licenseKey = '',
  allowCustomSource = false,
} = {}) {
  const cleanKey = String(licenseKey || process.env.TRAVEL_OS_LICENSE_KEY || '').trim();
  if (!cleanKey) {
    throw new Error('A Travel-OS license key (--license-key or TRAVEL_OS_LICENSE_KEY) is required to download the engine package.');
  }
  const parsedOrigin = new URL(String(consoleUrl || DEFAULT_OPTIONS.consoleUrl).trim().replace(/\/+$/, ''));
  const host = parsedOrigin.hostname.toLowerCase();
  const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  if (parsedOrigin.protocol !== 'https:' && !isLoopback) {
    throw new Error(`Refusing non-HTTPS Console URL "${parsedOrigin.origin}".`);
  }
  const authHeaders = {
    'x-travel-os-license-key': cleanKey,
    'User-Agent': 'create-travel-os',
  };
  const metaRes = await fetch(`${parsedOrigin.origin}/api/releases/latest`, {
    method: 'GET',
    headers: { ...authHeaders, Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  });
  const meta = await metaRes.json().catch(() => null);
  if (!metaRes.ok || !meta?.ok || !meta?.version || !meta?.files?.tarball) {
    throw new Error(meta?.error || `Console release metadata request failed (HTTP ${metaRes.status}).`);
  }
  const rawTag = String(meta.tag || `v${meta.version}`).trim();
  const verMatch = /^v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(String(meta.version).trim());
  if (!verMatch) {
    throw new Error(`Invalid release version "${meta.version}" returned by Console.`);
  }
  const version = verMatch[1];
  const tag = `v${version}`;
  if (rawTag && rawTag !== tag && rawTag !== version) {
    throw new Error(`Release tag "${rawTag}" does not match version "${version}".`);
  }
  const tarballName = path.posix.basename(String(meta.files.tarball).trim());
  const tarVerMatch = /^repunto-travel-os-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\.tgz$/i.exec(tarballName);
  if (!tarVerMatch || tarVerMatch[1] !== version) {
    throw new Error(
      `Release asset mismatch: expected repunto-travel-os-${version}.tgz for tag ${tag}, got "${meta.files.tarball}".`
    );
  }
  const sumsName = 'SHA256SUMS';
  const sigName = 'SHA256SUMS.sig';
  const baseUrl = `${parsedOrigin.origin}/api/releases/${encodeURIComponent(tag)}`;

  const fetchBytes = async (fileName) => {
    const res = await fetch(`${baseUrl}/${encodeURIComponent(fileName)}`, {
      method: 'GET',
      headers: authHeaders,
      redirect: 'error',
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) {
      const errJson = await res.json().catch(() => null);
      throw new Error(errJson?.error || `Failed downloading ${fileName} (HTTP ${res.status}).`);
    }
    return Buffer.from(await res.arrayBuffer());
  };

  const [tarballBytes, sumsBytes, sigBytes] = await Promise.all([
    fetchBytes(tarballName),
    fetchBytes(sumsName),
    fetchBytes(sigName),
  ]);

  verifyTarballAgainstSignedSums({
    tarballBytes,
    tarballFileName: tarballName,
    sumsBytes,
    sigContent: sigBytes.toString('utf8'),
    expectedTag: tag,
    allowCustomSource,
  });

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'create-travel-os-dl-'));
  const tarballPath = path.join(tempDir, path.basename(tarballName));
  fs.writeFileSync(tarballPath, tarballBytes);
  return { tarballPath, cleanupDir: tempDir, tag };
}

async function runCli() {
  const { targetDir, yes, options } = parseArgs();

  console.log('\n======================================================');
  console.log(`   CREATE TRAVEL-OS — PROJECT SCAFFOLDER v${KERNEL_VERSION}   `);
  console.log('======================================================\n');

  if (!yes && process.stdin.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      const nameAnswer = await rl.question(`Agency Name (${options.name}): `);
      if (nameAnswer.trim()) options.name = nameAnswer.trim();

      const domainAnswer = await rl.question(`Official Domain / URL (${options.domain}): `);
      if (domainAnswer.trim()) options.domain = domainAnswer.trim();

      const whatsappAnswer = await rl.question(`WhatsApp Number (${options.whatsapp}): `);
      if (whatsappAnswer.trim()) options.whatsapp = whatsappAnswer.trim().replace(/\D/g, '');

      const currencyAnswer = await rl.question(`Base Currency (${options.currency}): `);
      if (currencyAnswer.trim()) options.currency = currencyAnswer.trim().toUpperCase();
    } finally {
      rl.close();
    }
  }

  console.log(`Creating new Travel-OS project in: ${path.resolve(process.cwd(), targetDir)}...\n`);

  let dlCleanup = null;
  try {
    const envConsoleUrl = String(process.env.FLEET_CONSOLE_URL || '').trim();
    if (!options.consoleUrl || options.consoleUrl === DEFAULT_OPTIONS.consoleUrl) {
      if (envConsoleUrl) options.consoleUrl = envConsoleUrl;
    }
    const effectiveKey = String(options.licenseKey || process.env.TRAVEL_OS_LICENSE_KEY || '').trim();
    const localTarball = findKernelTarball(KERNEL_VERSION);
    const hasCustomConsole = Boolean(
      (options.consoleUrl && options.consoleUrl !== DEFAULT_OPTIONS.consoleUrl) || envConsoleUrl
    );
    if ((!localTarball || Boolean(options.licenseKey) || hasCustomConsole) && effectiveKey) {
      console.log(`\nDownloading verified @repunto/travel-os package from ${options.consoleUrl}...`);
      const downloaded = await downloadConsoleTarballForCreate({
        consoleUrl: options.consoleUrl,
        licenseKey: effectiveKey,
        allowCustomSource: Boolean(options.allowCustomSource),
      });
      options.tarballPath = downloaded.tarballPath;
      dlCleanup = downloaded.cleanupDir;
      console.log(`✔ Verified ${downloaded.tag} signature (Ed25519 + SHA-256).`);
    }
    const res = scaffoldSatellite(targetDir, options);
    console.log(`✔ Project scaffolded successfully for "${res.name}"!`);
    console.log(`  Travel-OS Framework: @repunto/travel-os@${res.version}\n`);
    console.log('Next steps:');
    console.log(`  1. cd ${targetDir}`);
    console.log('  2. npm install');
    console.log('  3. npm run dev\n');
  } catch (err) {
    console.error('❌ Scaffolding error:', err.message);
    process.exit(1);
  } finally {
    if (dlCleanup) {
      try { fs.rmSync(dlCleanup, { recursive: true, force: true }); } catch {}
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  runCli();
}
