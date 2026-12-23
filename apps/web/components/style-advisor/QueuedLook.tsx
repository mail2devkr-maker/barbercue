"use client";

import { useEffect, useState } from "react";
import type { StyleJobState } from "@barbercue/shared";
import { getStyleJob } from "../../lib/style-advisor-api";
import { LinkButton } from "../ui/Button";
import styles from "./style-advisor.module.css";

const TEXT: Record<StyleJobState, string> = {
  queued: "Your photo is in the queue. This usually takes about 5 minutes; longer if others are waiting.",
  working: "Your new look is being made now. About 5 minutes.",
  done: "✓ Your new look is ready.",
  failed: "We could not make this look. Your free look was given back. Please try again.",
};

/** Follows a picture being made later. The customer may leave: it is saved to My Looks anyway. */
export function QueuedLook({ jobId }: { jobId: string }) {
  const [state, setState] = useState<StyleJobState>("queued");

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      getStyleJob(jobId)
        .then((job) => {
          if (!active) return;
          setState(job.state);
          if (job.state === "queued" || job.state === "working") timer = setTimeout(check, 15_000);
        })
        .catch(() => active && setState("failed"));
    };
    check();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [jobId]);

  return (
    <div className={styles.startOverWrap} role="status">
      <p className={styles.keptNote}>{TEXT[state]}</p>
      {(state === "queued" || state === "working") && <p className={styles.hint}>You can close this page. We will notify you.</p>}
      {state === "done" && <LinkButton href="/account/style-gallery">See it in My Looks</LinkButton>}
    </div>
  );
}
