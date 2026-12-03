import React, { useState } from 'react';
import { EmptyState, SectionHead } from '../components/ui.tsx';
import { isVideo, Lightbox } from '../components/Lightbox.tsx';
import type { Route } from '../lib/state.ts';
import type { GalleryItem } from '../types.ts';

interface Props {
  items: GalleryItem[];
  onNavigate: (route: Route) => void;
}

/** Every media of an item, cover first — what the lightbox pages through. */
const mediaOf = (item: GalleryItem) => [item.imageUrl, ...(item.mediaUrls ?? [])];

export const GalleryPage: React.FC<Props> = ({ items, onNavigate }) => {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  const active = openIndex === null ? null : items[openIndex];

  return (
    <div className="page">
      <div className="hero">
        <div className="lbl">Portfolio</div>
        <div className="big">{items.length ? `${items.length} work${items.length === 1 ? '' : 's'}` : 'Work samples'}</div>
        <p style={{ fontSize: 12, opacity: 0.92, marginTop: 10 }}>
          Tap a work to open it — many have several photos and videos inside.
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
          {items.map((g, i) => {
            const media = mediaOf(g);
            return (
              <button
                key={g.id}
                type="button"
                className="gitem"
                onClick={() => setOpenIndex(i)}
                aria-label={`Open ${g.title}${media.length > 1 ? `, ${media.length} items` : ''}`}
              >
                {isVideo(g.imageUrl) ? (
                  <video src={g.imageUrl} muted playsInline preload="metadata" />
                ) : (
                  <img src={g.imageUrl} alt="" loading="lazy" />
                )}
                {media.length > 1 && <span className="gcount">{media.length}</span>}
                {g.title && <span className="gtitle">{g.title}</span>}
              </button>
            );
          })}
        </div>
      )}

      {active && (
        <Lightbox media={mediaOf(active)} title={active.title} onClose={() => setOpenIndex(null)} />
      )}
    </div>
  );
};
