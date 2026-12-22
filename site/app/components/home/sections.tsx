import { Link } from 'react-router';
import { TwinMark } from '@/components/wordmark';
import { repoUrl } from '@/lib/shared';
import { CopyCommand } from './copy-command';
import { TwinPanel } from '@/components/diagrams/twin-panel';
import { Onboard } from './onboard';
import { oneLine, type HomeCopy } from './copy';
import type { Locale } from '@/lib/i18n';
import { BRIEF_SOURCES, BriefSample } from '@/components/diagrams/brief-flow';
import { Rich } from '@/components/parts/rich';
import { IsoScene } from './iso';
import { copy as isoCopy } from '../../../iso/copy';
import { LineField } from './line-field';
import { LiveFilm } from './live-film';
import { Terminal } from './terminal';

const shell = 'mx-auto w-full max-w-[1160px] px-4 md:px-8';

export function Hero({ c, docs }: { c: HomeCopy; docs: string }) {
  return (
    <div className="home-hero">
      <LineField />
      <div className="home-hero-grid" aria-hidden />
      <section className={`${shell} relative grid grid-cols-1 items-center gap-x-12 gap-y-14 pt-14 pb-20 md:pt-24 md:pb-28 lg:grid-cols-12`}>
        <div className="min-w-0 lg:col-span-5">
          <p className="home-kicker">
            <span className="home-kicker-dot" aria-hidden />
            {c.hero.kicker}
          </p>
          <h1 className="home-h1 mt-6 whitespace-pre-line">{c.hero.title}</h1>
          <p className="mt-6 max-w-[34rem] text-[1.075rem] leading-relaxed text-fd-muted-foreground">{c.hero.lede}</p>
          <div className="mt-8 max-w-[34rem]">
            <CopyCommand command={oneLine} label={c.hero.copy} done={c.hero.copied} />
            <p className="mt-2.5 text-[0.8125rem] text-fd-muted-foreground">{c.hero.needs}</p>
          </div>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to={docs} className="home-btn home-btn-primary">
              {c.hero.docs}
            </Link>
            <a href={repoUrl} className="home-btn">
              {c.hero.github}
            </a>
          </div>
        </div>
        <div className="home-hero-visual min-w-0 lg:col-span-7">
          <Terminal t={c.terminal} />
        </div>
      </section>
    </div>
  );
}

export function HowItWorks({ c, eyebrow, lang }: { c: HomeCopy['flow']; eyebrow: string; lang: Locale }) {
  return (
    <section aria-labelledby="flow" className="home-section">
      <div className={`${shell} py-20 md:py-28`}>
        <p className="home-eyebrow">{eyebrow}</p>
        <h2 id="flow" className="home-h2 max-w-[44rem]">
          {c.title}
        </h2>
        <p className="mt-4 max-w-[44rem] text-[0.975rem] leading-relaxed text-fd-muted-foreground">{c.body}</p>
        <IsoScene id="flow" lang={lang} label={c.label} className="mt-10" />
        <p className="home-iso-note">{c.note}</p>
      </div>
    </section>
  );
}

export function Web({ c, eyebrow, docs }: { c: HomeCopy['web']; eyebrow: string; docs: string }) {
  return (
    <section aria-labelledby="web" className="home-section">
      <div className={`${shell} py-20 md:py-28`}>
        <p className="home-eyebrow">{eyebrow}</p>
        <h2 id="web" className="home-h2 max-w-[44rem]">
          {c.title}
        </h2>
        <p className="mt-4 max-w-[44rem] text-[0.975rem] leading-relaxed text-fd-muted-foreground">{c.body}</p>
        <Link to={`${docs}/web-page`} className="home-link mt-3">
          {c.more}
        </Link>
        <LiveFilm c={c} />
        <dl className="mt-10 grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
          {c.pages.map((page) => (
            <div key={page.name}>
              <dt className="font-display text-[1.1rem] font-semibold">{page.name}</dt>
              <dd className="mt-1.5 text-[0.9rem] leading-relaxed text-fd-muted-foreground">{page.body}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

const COLLECTORS = ['calendar', 'projects', 'notes', 'runs', 'journal', 'deps', 'disk', 'inbox', 'radar', 'history', 'audit', 'onboard'] as const;

const inBrief = new Set<string>(BRIEF_SOURCES);

export function Brief({ c, eyebrow, lang, docs }: { c: HomeCopy['brief']; eyebrow: string; lang: Locale; docs: string }) {
  return (
    <section aria-labelledby="brief" className="home-section">
      <div className={`${shell} py-20 md:py-28`}>
        <div className="grid grid-cols-1 gap-x-12 gap-y-4 lg:grid-cols-12 lg:items-end">
          <div className="min-w-0 lg:col-span-6">
            <p className="home-eyebrow">{eyebrow}</p>
            <h2 id="brief" className="home-h2">
              {c.title}
            </h2>
          </div>
          <div className="min-w-0 lg:col-span-6">
            <p className="text-[0.975rem] leading-relaxed text-fd-muted-foreground">{c.body}</p>
            <Link to={`${docs}/concepts/brief`} className="home-link mt-3">
              {c.more}
            </Link>
          </div>
        </div>
        <IsoScene id="brief" lang={lang} label={isoCopy[lang].brief.status.join(' ')} className="mt-10" />
        <figure className="mt-10 md:mt-12">
          <div className="home-feed" aria-hidden>
            {COLLECTORS.map((name) => (
              <span key={name} className={inBrief.has(name) ? 'is-lit' : undefined}>
                {name}
              </span>
            ))}
          </div>
          <BriefSample lang={lang} label={c.label} sources className="dg-term home-brief" />
          <figcaption className="mt-3 text-[0.8125rem] text-fd-muted-foreground">{c.caption}</figcaption>
        </figure>
      </div>
    </section>
  );
}

export function Learn({ c, eyebrow, lang, docs }: { c: HomeCopy['learn']; eyebrow: string; lang: Locale; docs: string }) {
  return (
    <section aria-labelledby="learn" className="home-section">
      <div className={`${shell} py-20 md:py-28`}>
        <p className="home-eyebrow">{eyebrow}</p>
        <h2 id="learn" className="home-h2 max-w-[44rem]">
          {c.title}
        </h2>
        <div className="mt-4 max-w-[44rem] space-y-4 text-[0.975rem] leading-relaxed text-fd-muted-foreground">
          {c.body.map((p) => (
            <p key={p}>
              <Rich text={p} />
            </p>
          ))}
        </div>
        <Link to={`${docs}/concepts/context`} className="home-link mt-3">
          {c.more}
        </Link>
        <IsoScene id="identity" lang={lang} label={isoCopy[lang].identity.status.join(' ')} className="mt-10" />
        <div className="home-learn mt-10 max-w-[44rem]">
          <Onboard c={c.card} />
        </div>
      </div>
    </section>
  );
}

export function Work({ c, eyebrow, lang, docs }: { c: HomeCopy['work']; eyebrow: string; lang: Locale; docs: string }) {
  return (
    <section aria-labelledby="work" className="home-stage">
      <div className={`${shell} py-20 md:py-28`}>
        <div className="mx-auto max-w-[46rem] text-center">
          <p className="home-eyebrow justify-center">{eyebrow}</p>
          <h2 id="work" className="home-h2">
            {c.title}
          </h2>
          <p className="mt-4 text-[0.975rem] leading-relaxed text-fd-muted-foreground">{c.body}</p>
        </div>
        <IsoScene id="dispatch" lang={lang} label={isoCopy[lang].dispatch.status.join(' ')} className="mt-10" />
        <div className="mt-16 grid grid-cols-1 gap-x-12 gap-y-8 md:mt-24 lg:grid-cols-12 lg:items-start">
          <div className="home-panel min-w-0 lg:sticky lg:top-28 lg:col-span-5 lg:pt-10">
            <h3>{c.panel.title}</h3>
            <p>
              <Rich text={c.panel.body} />
            </p>
            <Link to={`${docs}/daily-use#the-status-band`} className="home-link mt-4">
              {c.panel.more}
            </Link>
          </div>
          <div className="min-w-0 lg:col-span-7">
            <TwinPanel lang={lang} withCaption={false} />
          </div>
        </div>
        <ul className="mt-14 grid grid-cols-1 gap-10 md:mt-20 md:grid-cols-3 md:gap-8">
          {c.claims.map((claim) => (
            <li key={claim.title} className="home-claim">
              <h3>{claim.title}</h3>
              <p>
                <Rich text={claim.body} />
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function Data({ c, eyebrow, lang, docs }: { c: HomeCopy['data']; eyebrow: string; lang: Locale; docs: string }) {
  return (
    <section aria-labelledby="data" className="home-section">
      <div className={`${shell} py-20 md:py-28`}>
        <p className="home-eyebrow">{eyebrow}</p>
        <h2 id="data" className="home-h2 max-w-[44rem]">
          {c.title}
        </h2>
        <p className="mt-4 max-w-[44rem] text-[0.975rem] leading-relaxed text-fd-muted-foreground">{c.body}</p>
        <Link to={`${docs}/concepts/your-data`} className="home-link mt-4">
          {c.more}
        </Link>
        <IsoScene id="data" lang={lang} label={isoCopy[lang].data.status.join(' ')} className="mt-10" />
      </div>
    </section>
  );
}

export function Install({ c, docs }: { c: HomeCopy['install']; docs: string }) {
  return (
    <section aria-labelledby="install" className="home-section">
      <div className={`${shell} py-20 md:py-28`}>
        <h2 id="install" className="home-h2">
          {c.title}
        </h2>
        <p className="mt-4 max-w-[40rem] text-[0.975rem] leading-relaxed text-fd-muted-foreground">{c.body}</p>
        <ol className="mt-12 grid gap-10 lg:grid-cols-3 lg:gap-8">
          {c.steps.map((s, i) => (
            <li key={s.title} className="flex min-w-0 flex-col">
              <span className="home-step-n" aria-hidden>
                {i + 1}
              </span>
              <h3 className="mt-4 font-display text-[1.1rem] font-semibold">{s.title}</h3>
              <p className="mt-2 text-[0.9rem] leading-relaxed text-fd-muted-foreground">
                <Rich text={s.body} />
              </p>
              {s.code && (
                <pre className="mt-5 overflow-x-auto rounded-lg border border-fd-border bg-fd-card px-4 py-3 font-mono text-[0.78rem] leading-[1.75] lg:mt-auto">
                  <code>{s.code}</code>
                </pre>
              )}
            </li>
          ))}
        </ol>
        <Link to={docs} className="home-btn mt-12">
          {c.guide}
        </Link>
      </div>
    </section>
  );
}

export function Footer({ c, docs, other }: { c: HomeCopy['footer']; docs: string; other: string }) {
  return (
    <footer className="border-t border-fd-border">
      <div className={`${shell} flex flex-col gap-6 py-10 text-[0.875rem] md:flex-row md:items-center md:justify-between`}>
        <div className="flex items-center gap-3">
          <TwinMark className="size-5" />
          <span className="text-fd-muted-foreground">{c.line}</span>
        </div>
        <nav className="flex gap-6 text-fd-muted-foreground">
          <Link to={docs} className="hover:text-fd-foreground">
            {c.docs}
          </Link>
          <a href={repoUrl} className="hover:text-fd-foreground">
            {c.github}
          </a>
          <Link to={other} className="hover:text-fd-foreground">
            {c.other}
          </Link>
        </nav>
      </div>
    </footer>
  );
}
