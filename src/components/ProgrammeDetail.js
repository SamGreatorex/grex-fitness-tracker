"use client";

import { loginHref } from "../lib/loginRedirect";
import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "./AuthProvider";
import { api } from "../lib/apiClient";
import AppHeader from "./AppHeader";
import WeekProgress from "./WeekProgress";
import { canMakeEditable, isOverPlanLimit, isOwnersOwn, isReadOnly, isTrainerLed, programmeBasePath } from "../lib/programLead";
import { accessFor } from "../lib/billing";
import ConfirmDialog, { useConfirm } from "./ConfirmDialog";
import { canRestartDay } from "../lib/restartDay";
import { formatCardio, isCardio } from "../lib/exerciseTypes";
import styles from "./ProgrammeDetail.module.css";

// One programme: where its current run is, and each day to start/view.
// Shared by the client's own /programs/[programId] page and trainer mode's
// /trainer/clients/[userId]/programmes/[programId]/run page — the `userId`
// route param is set only in the latter, meaning a trainer is running this
// (trainer-led) programme for that client. A client opening one of their
// own trainer-led programmes gets it view-only, as does anyone opening a
// read-only one (frozen when their trainer released them as an in-person
// client) — a user-led one of those can be made editable again.
export default function ProgrammeDetail({ clientName }) {
  const [confirm, confirmDialog] = useConfirm();
  const { programId, userId: clientUserId } = useParams();
  const router = useRouter();
  const { user, profile, loading: sessionLoading } = useAuth();
  const basePath = programmeBasePath(programId, clientUserId);
  // Runs/sessions are stored under the client; a trainer asks for theirs.
  const subject = clientUserId ? { userId: clientUserId } : {};

  const [program, setProgram] = useState(null);
  const [run, setRun] = useState(null);
  const [lastRun, setLastRun] = useState(null);
  // The latest logged session for each day of each week of the run being
  // shown: { [week]: { [dayId]: session } }.
  const [sessionsByWeek, setSessionsByWeek] = useState({});
  // The week whose days are listed — any week reached so far can be picked
  // to look back at (and correct) what was logged. null = the current week.
  const [pickedWeek, setPickedWeek] = useState(null);
  const [starting, setStarting] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [error, setError] = useState("");
  const [confirmUnlock, setConfirmUnlock] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState("");

  useEffect(() => {
    if (!sessionLoading && !user) router.replace(loginHref());
  }, [sessionLoading, user, router]);

  const load = useCallback(async () => {
    const who = clientUserId ? { userId: clientUserId } : {};
    try {
      const [{ program }, { runs }] = await Promise.all([
        api.get(`/api/programs/${programId}`),
        api.get("/api/runs", { programId, ...who }),
      ]);
      setProgram(program);
      const activeRun = runs.find((r) => r.status === "active") || null;
      setRun(activeRun);
      setLastRun(runs[0] || null);

      // The active run — or, once a programme's finished, the run just
      // completed, so its weeks can still be looked back on and corrected.
      const shownRun = activeRun ?? (runs[0]?.status === "completed" ? runs[0] : null);
      if (shownRun) {
        const { sessions } = await api.get("/api/sessions", { runId: shownRun.runId, ...who });
        // Newest first, so the first one seen per week/day is the latest.
        sessions.sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt));
        const byWeek = {};
        for (const session of sessions) {
          const week = (byWeek[session.week] ??= {});
          if (!week[session.dayId]) week[session.dayId] = session;
        }
        setSessionsByWeek(byWeek);
      } else {
        setSessionsByWeek({});
      }
    } catch (err) {
      setError(err.message || "Could not load program.");
    }
  }, [programId, clientUserId]);

  useEffect(() => {
    if (!user) return;
    (async () => {
      await load();
    })();
  }, [user, load]);

  const startProgram = async () => {
    setStarting(true);
    setError("");
    try {
      const { run } = await api.post("/api/runs", {
        programId,
        programName: program.name,
        durationWeeks: program.durationWeeks,
      });
      setRun(run);
      await load();
    } catch (err) {
      setError(err.message || "Could not start program.");
    } finally {
      setStarting(false);
    }
  };

  const restart = async (scope) => {
    const ok = await confirm(
      scope === "program"
        ? {
            title: "Restart this programme?",
            body: "This removes the current run and takes you back to the start screen. Logged workouts are kept, and it begins again from week 1 when started.",
            confirmLabel: "Restart programme",
            danger: true,
          }
        : {
            title: `Restart week ${run.currentWeek}?`,
            body: "This clears everything logged for this week so far.",
            confirmLabel: "Restart week",
            danger: true,
          }
    );
    if (!ok) return;

    setRestarting(true);
    setError("");
    try {
      await api.post(`/api/runs/${encodeURIComponent(run.runId)}/restart`, { scope, week: run.currentWeek, ...subject });
      await load();
    } catch (err) {
      setError(err.message || "Could not restart.");
    } finally {
      setRestarting(false);
    }
  };

  const unlock = async () => {
    setUnlocking(true);
    setUnlockError("");
    try {
      const { program: updated } = await api.post(`/api/programs/${programId}/unlock`);
      setProgram(updated);
      setConfirmUnlock(false);
    } catch (err) {
      setUnlockError(err.message || "Could not make this programme editable.");
    } finally {
      setUnlocking(false);
    }
  };

  if (sessionLoading || !user) return null;

  const backHref = clientUserId ? `/trainer/clients/${clientUserId}` : "/";
  const backLabel = clientUserId ? clientName || "Client" : "Programs";

  if (!program) {
    return (
      <>
        <AppHeader backHref={backHref} backLabel={backLabel} />
        <main className={styles.main}>{error && <p>{error}</p>}</main>
      </>
    );
  }

  const trainerLed = isTrainerLed(program);
  const readOnly = isReadOnly(program);
  // The client looking at a programme their trainer runs with them, or
  // anyone looking at a read-only one.
  const viewOnly = (trainerLed && !clientUserId) || readOnly;
  // One the client built (or adopted) themselves — fully editable from the builder.
  const ownBuild = !clientUserId && !readOnly && program.ownerUserId === user.userId && isOwnersOwn(program);
  const mayUnlock = !clientUserId && program.ownerUserId === user.userId && canMakeEditable(program);
  const programmeLimit = accessFor(profile).programmeLimit;
  const canStart = !run && !viewOnly;
  const dayHref = (day) => `${basePath}/day/${day.dayId}?runId=${encodeURIComponent(run.runId)}&week=${run.currentWeek}`;

  // Weeks that can be picked: every one reached so far in the active run, or
  // every week of a finished one.
  const finishedRun = !run && lastRun?.status === "completed" ? lastRun : null;
  const currentWeek = run ? Math.min(run.currentWeek, program.durationWeeks) : null;
  const lastReachedWeek = run ? currentWeek : finishedRun ? program.durationWeeks : 0;
  const shownWeek = Math.min(pickedWeek ?? currentWeek ?? lastReachedWeek, lastReachedWeek);
  // Looking back at an earlier week (or a finished programme): its logged
  // days can be viewed and edited, but nothing new is started there.
  const lookingBack = shownWeek > 0 && shownWeek !== currentWeek;
  const sessionByDayId = sessionsByWeek[shownWeek] ?? {};
  // Every logged day of the run — a day can only be restarted while nothing
  // after it has been logged (see canRestartDay).
  const runSessions = Object.values(sessionsByWeek).flatMap((days) => Object.values(days));
  const sessionHref = (session, edit = false) =>
    `${basePath}/sessions/${encodeURIComponent(session.sessionId)}${edit ? "?edit=1" : ""}`;

  return (
    <>
      <AppHeader backHref={backHref} backLabel={backLabel} />
      <main className={styles.main}>
        <div className={styles.titleRow}>
          <h1 className={styles.title}>{program.name}</h1>
          {clientUserId ? (
            <Link href={`/trainer/clients/${clientUserId}/programmes/${programId}`} className={styles.editNameButton}>
              Edit programme
            </Link>
          ) : (
            // Ones their PT built can't be changed by the client at all.
            ownBuild && (
              <Link href={`/programs/${programId}/edit`} className={styles.editNameButton}>
                Edit programme
              </Link>
            )
          )}
        </div>
        <p className={styles.goal}>
          {[program.goal, `${program.days.length} days/week`, `${program.durationWeeks} weeks`].filter(Boolean).join(" · ")}
        </p>

        {readOnly && !clientUserId ? (
          <>
          <div className={styles.leadNote}>
            <span className={styles.leadBadge}>Read only</span>
            {trainerLed ? (
              <span>
                {program.createdByName || "Your trainer"} ran this programme with you. It stays view only — you can still see it and
                the workouts you logged.
              </span>
            ) : isOverPlanLimit(program) ? (
              <span>
                Your plan allows {programmeLimit ?? "a limited number of"} programmes and you&apos;d built more, so they&apos;re all view
                only until you choose which to keep. Make this one editable to run and change it again.
              </span>
            ) : (
              <span>
                This programme came from your time with your trainer, so it&apos;s view only. Make it editable to run and change it
                yourself.
              </span>
            )}
          </div>
          {mayUnlock && (
            <button type="button" className={styles.unlockButton} onClick={() => setConfirmUnlock(true)}>
              Make editable
            </button>
          )}
          </>
        ) : trainerLed && (
          <p className={styles.leadNote}>
            <span className={styles.leadBadge}>Trainer led</span>
            {clientUserId
              ? `You run these sessions with ${clientName || "your client"} — workouts are logged to their history.`
              : `${program.createdByName || "Your trainer"} runs these sessions with you. You can view the programme and your logged workouts here.`}
          </p>
        )}

        {error && <p>{error}</p>}

        <div className={styles.progressRow}>
          {run || finishedRun ? (
            <WeekProgress
              durationWeeks={program.durationWeeks}
              currentWeek={run ? run.currentWeek : program.durationWeeks + 1}
              selectedWeek={shownWeek}
              onSelectWeek={(week) => setPickedWeek(week)}
            />
          ) : (
            <span />
          )}
          {canStart && (
            <button type="button" className={styles.startButton} disabled={starting} onClick={startProgram}>
              {starting ? "Starting…" : lastRun ? "Start again" : "Start program"}
            </button>
          )}
        </div>

        {run && !viewOnly && (
          <div className={styles.restartRow}>
            <button
              type="button"
              className={styles.restartLink}
              disabled={restarting}
              onClick={() => restart("week")}
            >
              Restart week {run.currentWeek}
            </button>
            <button
              type="button"
              className={styles.restartLink}
              disabled={restarting}
              onClick={() => restart("program")}
            >
              Restart programme
            </button>
          </div>
        )}

        {shownWeek > 0 && (
          <div className={styles.weekHeading}>
            <span className={styles.weekHeadingTitle}>
              Week {shownWeek}
              {shownWeek === currentWeek ? " · this week" : finishedRun ? "" : " · completed"}
            </span>
            {lookingBack && run && (
              <button type="button" className={styles.restartLink} onClick={() => setPickedWeek(null)}>
                Back to week {currentWeek}
              </button>
            )}
          </div>
        )}
        {lookingBack && !viewOnly && (
          <p className={styles.weekHint}>Open a day to see what you logged, or tap Edit to correct it.</p>
        )}

        <div className={styles.days}>
          {program.days.map((day) => {
            const doneSession = sessionByDayId[day.dayId];
            const viewButton = doneSession && (
              <button type="button" className={styles.dayButton} onClick={() => router.push(sessionHref(doneSession))}>
                View
              </button>
            );
            const editButton = doneSession && (
              <button type="button" className={styles.dayButton} onClick={() => router.push(sessionHref(doneSession, true))}>
                Edit
              </button>
            );
            return (
              <div key={day.dayId} className={`${styles.dayCard} ${doneSession ? styles.dayCardDone : ""}`}>
                <div>
                  <p className={styles.dayName}>
                    {day.label}
                    {doneSession && <span className={styles.doneBadge}>✓ Done</span>}
                  </p>
                  {day.subtitle && <p className={styles.daySubtitle}>{day.subtitle}</p>}
                  {viewOnly ? (
                    <ul className={styles.dayExercises}>
                      {day.exercises.map((ex) => (
                        <li key={ex.exerciseId}>
                          {ex.name}
                          <span className={styles.dayExerciseTarget}>
                            {isCardio(ex)
                              ? formatCardio({ settings: ex.settings, seconds: ex.targetSeconds })
                              : `${ex.targetSets} × ${ex.targetReps ?? "—"}`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className={styles.dayMeta}>{day.exercises.length} exercises</p>
                  )}
                </div>

                {viewOnly ? (
                  viewButton
                ) : lookingBack ? (
                  // An earlier week: view or correct what was logged; a day
                  // that wasn't done can't be started back there.
                  doneSession ? (
                    <div className={styles.dayButtonGroup}>
                      {viewButton}
                      {editButton}
                    </div>
                  ) : (
                    <span className={styles.notLogged}>Not logged</span>
                  )
                ) : !run ? (
                  <button type="button" className={styles.dayButton} disabled>
                    Start program first
                  </button>
                ) : doneSession ? (
                  <div className={styles.dayButtonGroup}>
                    {viewButton}
                    {editButton}
                    {canRestartDay(program, runSessions, { week: shownWeek, dayId: day.dayId }) && (
                      <button type="button" className={styles.dayButton} onClick={() => router.push(dayHref(day))}>
                        Restart
                      </button>
                    )}
                  </div>
                ) : (
                  <button type="button" className={styles.dayButton} onClick={() => router.push(dayHref(day))}>
                    {`Start ${day.label}`}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {!run && lastRun?.status === "completed" && (
          <p className={styles.completedSummary}>
            {viewOnly
              ? `You completed this program on ${new Date(lastRun.completedAt).toLocaleDateString()}.`
              : `${clientUserId ? "They" : "You"} completed this program on ${new Date(lastRun.completedAt).toLocaleDateString()}. Start it again above to run another ${program.durationWeeks} weeks.`}
          </p>
        )}
      </main>

      {confirmUnlock && (
        <ConfirmDialog
          title={`Make "${program.name}" editable?`}
          confirmLabel="Make editable"
          busyLabel="Saving…"
          busy={unlocking}
          error={unlockError}
          onConfirm={unlock}
          onCancel={() => {
            setConfirmUnlock(false);
            setUnlockError("");
          }}
        >
          <p>You&apos;ll be able to run it, edit it and delete it, like a programme you built yourself.</p>
          {programmeLimit != null && (
            <p>
              It counts as one of the {programmeLimit} programmes your plan allows, and can&apos;t be made read only again.
            </p>
          )}
        </ConfirmDialog>
      )}
      {confirmDialog}
    </>
  );
}
