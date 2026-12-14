import Link from "next/link";
import styles from "./ProgramCard.module.css";
import WeekProgress from "./WeekProgress";
import { isReadOnly, isTrainerLed } from "../lib/programLead";

// `activeRun` (if any) is the program's currently in-progress run.
// `completedRun` (if any, and only relevant when there's no active run) is
// the most recent run that finished — shown as "✓ Completed" with a "Start
// again" button right here, no need to open the program first.
// Trainer-led programmes are run by the client's PT, so they're view-only
// here: badged, and never offer a start button. So are read-only ones
// (frozen when a trainer released them — see programLead.js).
export default function ProgramCard({ program, activeRun, completedRun, onStart, starting }) {
  const isCompleted = !activeRun && completedRun;
  const trainerLed = isTrainerLed(program);
  const readOnly = isReadOnly(program);

  return (
    <div className={`${styles.card} ${isCompleted ? styles.cardCompleted : ""}`}>
      {isCompleted && <span className={styles.completedBadge}>✓ Completed</span>}

      <Link href={`/programs/${program.programId}`} className={styles.cardLink}>
        <h3 className={styles.name}>{program.name}</h3>
        <p className={styles.goal}>
          {[program.goal, `${program.days.length} days/week`, `${program.durationWeeks} weeks`].filter(Boolean).join(" · ")}
        </p>
        {readOnly ? (
          <span className={styles.trainerLedBadge}>{trainerLed ? "Trainer led · read only" : "Read only · open to make editable"}</span>
        ) : (
          trainerLed && <span className={styles.trainerLedBadge}>Trainer led · view only</span>
        )}

        {activeRun && (
          <div className={styles.progressRow}>
            <WeekProgress durationWeeks={program.durationWeeks} currentWeek={activeRun.currentWeek} />
            <span className={`${styles.badge} ${styles.badgeActive}`}>
              Week {activeRun.currentWeek} in progress
            </span>
          </div>
        )}
      </Link>

      {!activeRun && !trainerLed && !readOnly && (
        <button type="button" className={styles.startButton} disabled={starting} onClick={onStart}>
          {starting ? "Starting…" : isCompleted ? "Start again" : "Start program"}
        </button>
      )}
    </div>
  );
}
