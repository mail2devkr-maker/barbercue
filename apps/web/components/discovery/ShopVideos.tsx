import type { SalonProfileDto } from "@barbercue/shared";
import styles from "./discovery-content.module.css";

/** The shop's own videos. They never start by themselves: the customer presses play. */
export function ShopVideos({ videos, salonName }: { videos: NonNullable<SalonProfileDto["videos"]>; salonName: string }) {
  return (
    <div className={styles.videoGrid}>
      {videos.map((video, index) => (
        // #t: phones otherwise show a black box until the video is played.
        <video
          key={video.id}
          src={`${video.url}#t=0.1`}
          controls
          playsInline
          preload="metadata"
          aria-label={`${salonName}, video ${index + 1} of ${videos.length}`}
        />
      ))}
    </div>
  );
}
