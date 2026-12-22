import { useEffect, useRef, useState } from 'react';
import { withBase } from '@/lib/shared';
import type { HomeCopy } from './copy';

const PHONE = '(max-width: 640px)';
const file = (name: string) => withBase(`/web/${name}`);

export function LiveFilm({ c }: { c: HomeCopy['web'] }) {
  const video = useRef<HTMLVideoElement>(null);
  const [wants, setWants] = useState(false);
  const [film, setFilm] = useState<string>();
  const [shown, setShown] = useState<string>();

  useEffect(() => {
    const phone = matchMedia(PHONE);
    const choose = () => {
      setShown(undefined);
      setFilm(file(phone.matches ? 'live-phone.mp4' : 'live-wide.mp4'));
    };
    choose();
    setWants(!matchMedia('(prefers-reduced-motion: reduce)').matches);
    phone.addEventListener('change', choose);
    return () => phone.removeEventListener('change', choose);
  }, []);

  useEffect(() => {
    const player = video.current;
    if (!player || !film || !wants) return;
    if (player.error) player.load();
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return player.pause();
        player.play().catch((e: unknown) => {
          if (!(e instanceof DOMException && e.name === 'AbortError')) setWants(false);
        });
      },
      { threshold: 0.25 },
    );
    seen.observe(player);
    return () => {
      seen.disconnect();
      player.pause();
    };
  }, [film, wants]);

  return (
    <figure className="home-film">
      <div>
        <picture>
          <source media={PHONE} srcSet={file('live-phone.webp')} width={780} height={1400} />
          <img src={file('live-wide.webp')} width={2480} height={1520} alt={c.label} loading="lazy" />
        </picture>
        <video ref={video} src={film} muted loop playsInline preload="none" aria-hidden tabIndex={-1} data-shown={film !== undefined && shown === film} onPlaying={() => setShown(film)} />
      </div>
      <figcaption>
        <span>{c.caption}</span>
        <button type="button" onClick={() => setWants(!wants)}>
          {wants ? c.pause : c.play}
        </button>
      </figcaption>
    </figure>
  );
}
