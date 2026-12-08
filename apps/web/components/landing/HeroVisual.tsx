import { HeroMotion } from "../customer-dashboard/HeroMotion";
import styles from "./landing.module.css";

/**
 * The hero behind the public landing headline: the same muted, looped barber clip as the customer
 * dashboard (owner, 8 Dec), right-anchored and faded into the dark left side, with the dark scrim
 * on top for text contrast. The still poster paints first and stays if the video can't play.
 */
export function HeroVisual() {
  return (
    <div className={`${styles.heroMedia} ${styles.heroMediaVideo}`} aria-hidden="true">
      <HeroMotion className={styles.heroMotion} />
      <div className={styles.heroScrim} />
    </div>
  );
}
