import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { EmptyState, SectionHead } from '../components/ui.tsx';
import type { Route } from '../lib/state.ts';
import type { GalleryItem } from '../types.ts';

interface Props {
  items: GalleryItem[];
  onNavigate: (route: Route) => void;
}

/** The admin uploader accepts video as well as images, and the stored URL keeps its extension. */
const VIDEO_EXT = /\.(mp4|m4v|mov|webm|ogv|ogg|3gp)([?#]|$)/i;
const isVideo = (url: string) => VIDEO_EXT.test(url);

export const GalleryPage: React.FC<Props> = ({ items, onNavigate }) => {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  const close = useCallback(() => setOpenIndex(null), []);
  const step = useCallback(
    (delta: number) => setOpenIndex((i) => (i === null ? i : (i + delta + items.length) % items.length)),
    [items.length]
  );

  useEffect(() => {
    if (openIndex === null || items.length < 2) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'ArrowLeft') step(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openIndex, items.length, close, step]);

  const active = openIndex === null ? null : items[openIndex];

  return (
    <div className="page">
      <div className="hero">
        <div className="lbl">Portfolio</div>
        <div className="big">{items.length ? `${items.length} work${items.length === 1 ? '' : 's'}` : 'Work samples'}</div>
        <p style={{ fontSize: 12, opacity: 0.92, marginTop: 10 }}>
          A look at what members get inside — tap any image or video to open it full screen.
        </p>
      </div>

      <SectionHead title="Latest work" action="Group days" onAction={() => onNavigate('home')} />

      {items.length === 0 ? (
        <EmptyState
          title="Nothing published yet"
          body="The admin adds portfolio images from the dashboard and they appear here for every customer."
          action={
            <button type="button" className="btn sm ghost" onClick={() => onNavigate('home')}>
              Back to the groups
            </button>
          }
        />
      ) : (
        <div className="gallery">
          {items.map((g, i) => (
            <button key={g.id} type="button" className="gitem" onClick={() => setOpenIndex(i)} aria-label={`Open work ${i + 1}`}>
              {isVideo(g.imageUrl) ? (
                <video src={g.imageUrl} muted playsInline preload="metadata" />
              ) : (
                <img src={g.imageUrl} alt={g.title} loading="lazy" />
              )}
            </button>
          ))}
        </div>
      )}

      {active && (
        <div className="lightbox" role="dialog" aria-label={active.title} onClick={close}>
          <button type="button" className="lbx close" aria-label="Close" onClick={close}>
            <X size={18} />
          </button>
          {items.length > 1 && (
            <>
              <button
                type="button"
                className="lbx prev"
                aria-label="Previous"
                onClick={(e) => {
                  e.stopPropagation();
                  step(-1);
                }}
              >
                <ChevronLeft size={22} />
              </button>
              <button
                type="button"
                className="lbx next"
                aria-label="Next"
                onClick={(e) => {
                  e.stopPropagation();
                  step(1);
                }}
              >
                <ChevronRight size={22} />
              </button>
            </>
          )}
          <div className="lbxbody" onClick={(e) => e.stopPropagation()}>
            {isVideo(active.imageUrl) ? (
              <video src={active.imageUrl} controls autoPlay playsInline />
            ) : (
              <img src={active.imageUrl} alt={active.title} />
            )}
          </div>
        </div>
      )}
    </div>
  );
};
