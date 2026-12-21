import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import type { RibbonInstance, RibbonOptions } from './video-ribbon';
import './video-ribbon.css';

export interface RibbonVideo {
  /** H.264 MP4: plays everywhere. */
  mp4: string;
  /** WebM (VP9), offered first where it's smaller, and for browsers without H.264. */
  webm?: string;
  /** Still frame: shown before it plays, with reduced motion, and when the video can't play. */
  poster: string;
  width: number;
  height: number;
}

export interface VideoRibbonProps extends Partial<Omit<RibbonOptions, 'aspect'>> {
  video: RibbonVideo;
  /** What the ribbon flows behind (or, for a ring, wraps round): a headline, usually. */
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

/**
 * A video playing along a long ribbon that twists and flows through 3D space. Scrolling makes it
 * flow and twist, the pointer bends it, and it only plays while on screen.
 *
 *   <VideoRibbon client:visible video={reel} shape="wave"><h2>Headline</h2></VideoRibbon>
 */
export default function VideoRibbon({ video, children, className = '', style, ...options }: VideoRibbonProps) {
  const ref = useRef<HTMLDivElement>(null);
  const shape = options.shape ?? 'wave';

  useEffect(() => {
    let cancelled = false;
    let instance: RibbonInstance | null = null;
    import('./video-ribbon')
      .then(({ mount }) => {
        if (!cancelled && ref.current)
          instance = mount(ref.current, { ...options, aspect: video.width / video.height });
      })
      // The flat strip and its poster are there from the start, so a failure only means no ribbon.
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  return (
    <div ref={ref} className={`vr vr--${shape} ${className}`} style={style}>
      <div className="vr-stage" aria-hidden="true">
        <div className="vr-strip">
          <video
            className="vr-video"
            muted
            playsInline
            loop
            preload="none"
            poster={video.poster}
            width={video.width}
            height={video.height}
            disablePictureInPicture
            tabIndex={-1}
          >
            {video.webm && <source src={video.webm} type="video/webm" />}
            <source src={video.mp4} type="video/mp4" />
          </video>
        </div>
      </div>
      {children && <div className="vr-content">{children}</div>}
      <button type="button" className="vr-toggle btn" hidden>
        Pause video
      </button>
    </div>
  );
}
