import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';

/** Uploads keep their original extension, so the stored URL is a reliable media-type signal. */
const VIDEO_EXT = /\.(mp4|m4v|mov|webm|ogv|ogg|3gp)([?#]|$)/i;
export const isVideo = (url: string) => VIDEO_EXT.test(url);

interface Props {
  media: string[];
  title?: string;
  initialIndex?: number;
  onClose: () => void;
}

/** Full-screen viewer used by the Gallery tab and the folder covers. */
export const Lightbox: React.FC<Props> = ({ media, title, initialIndex = 0, onClose }) => {
  const [index, setIndex] = useState(initialIndex);

  const step = useCallback(
    (delta: number) => setIndex((i) => (i + delta + media.length) % media.length),
    [media.length]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'ArrowLeft') step(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, step]);

  const src = media[index];
  if (!src) return null;

  return (
    <div className="lightbox" role="dialog" aria-label={title ?? 'Media'} onClick={onClose}>
      <button type="button" className="lbx close" aria-label="Close" onClick={onClose}>
        <X size={18} />
      </button>
      {media.length > 1 && (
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
        {isVideo(src) ? (
          <video key={src} src={src} controls autoPlay playsInline />
        ) : (
          <img key={src} src={src} alt={title ?? ''} />
        )}
        {(title || media.length > 1) && (
          <div className="lbcaption">
            <span>{title}</span>
            {media.length > 1 && (
              <b className="tabular">
                {index + 1} / {media.length}
              </b>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
