"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { api } from "../../../lib/apiClient";
import { useAuth } from "../../../components/AuthProvider";
import AppHeader from "../../../components/AppHeader";
import Dropdown from "../../../components/Dropdown";
import { ROLES } from "../../../lib/profile";
import { isTrainerLed } from "../../../lib/programLead";
import { TEMPLATE_SCOPES, isGlobalTemplate } from "../../../lib/templateScope";
import styles from "../page.module.css";
import { useConfirm } from "../../../components/ConfirmDialog";

const ALL = "all";
const GLOBAL = "global";

// Programme templates. Global ones (made or promoted by an admin) are
// shared with every user and trainer; a PT's own are theirs alone. PTs see
// global ones plus their own, and edit only their own. Admins see every
// template, can filter by trainer, edit any, and promote a trainer's
// template to global (or hand a global one back to its creator).
export default function TemplatesPage() {
  const [confirm, confirmDialog] = useConfirm();
  const { userId, profile } = useAuth();
  const isAdmin = profile?.role === ROLES.ADMIN;
  const [templates, setTemplates] = useState(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState(ALL);
  const [busyId, setBusyId] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const { programs } = await api.get("/api/programs", { scope: "templates" });
        setTemplates(programs);
      } catch (err) {
        setError(err.message || "Could not load templates.");
      }
    })();
  }, []);

  // Trainers with at least one template of their own (admin filter).
  const trainers = useMemo(() => {
    const byId = new Map();
    for (const t of templates ?? []) {
      if (!isGlobalTemplate(t) && t.createdBy && !byId.has(t.createdBy)) {
        byId.set(t.createdBy, t.createdBy === userId ? "You" : t.createdByName || "Unknown trainer");
      }
    }
    return [...byId].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [templates, userId]);

  const canEdit = (t) => isAdmin || (!isGlobalTemplate(t) && t.createdBy === userId);

  const setScope = async (t, scope) => {
    const global = scope === TEMPLATE_SCOPES.GLOBAL;
    const ok = await confirm(
      global
        ? {
            title: "Make it a global template?",
            body: `Every user and trainer will be able to use "${t.name}", and only admins will be able to edit it.`,
            confirmLabel: "Make global",
          }
        : {
            title: "Make it private again?",
            body: `"${t.name}" will be private to ${t.createdByName || "its creator"}. Programmes already started from it are kept.`,
            confirmLabel: "Make private",
          }
    );
    if (!ok) return;
    setBusyId(t.programId);
    setError("");
    try {
      const { program } = await api.put(`/api/programs/${t.programId}/scope`, { scope });
      setTemplates((list) => list.map((x) => (x.programId === program.programId ? program : x)));
    } catch (err) {
      setError(err.message || "Could not change the template.");
    } finally {
      setBusyId(null);
    }
  };

  const globals = (templates ?? []).filter(isGlobalTemplate);
  const trainerOwned = (templates ?? []).filter((t) => !isGlobalTemplate(t));
  const visibleTrainerOwned = filter === ALL ? trainerOwned : trainerOwned.filter((t) => t.createdBy === filter);
  const showGlobals = filter === ALL || filter === GLOBAL;
  const showTrainerOwned = filter !== GLOBAL;

  const renderRow = (t) => {
    const global = isGlobalTemplate(t);
    const info = (
      <span className={styles.info}>
        <span className={styles.name}>
          {t.name}
          <span className={global ? styles.globalBadge : styles.badge}>{global ? "Global" : "Private"}</span>
          <span className={styles.badge}>{isTrainerLed(t) ? "Trainer led" : "User led"}</span>
        </span>
        <span className={styles.meta}>
          {[t.goal, `${t.days.length} days/week`, `${t.durationWeeks} weeks`, `by ${t.createdBy === userId ? "you" : t.createdByName || "a trainer"}`]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </span>
    );
    return (
      <li key={t.programId} className={styles.templateItem}>
        {canEdit(t) ? (
          <Link href={`/trainer/templates/${t.programId}`} className={styles.row}>
            {info}
            <span className={styles.chevron} aria-hidden="true">
              ›
            </span>
          </Link>
        ) : (
          <div className={styles.row}>{info}</div>
        )}
        {isAdmin && (
          <button
            type="button"
            className={styles.secondaryButton}
            disabled={busyId === t.programId}
            onClick={() => setScope(t, global ? TEMPLATE_SCOPES.TRAINER : TEMPLATE_SCOPES.GLOBAL)}
          >
            {busyId === t.programId ? "Saving…" : global ? "Make private" : "Make global"}
          </button>
        )}
      </li>
    );
  };

  return (
    <>
      <AppHeader backHref={isAdmin ? "/admin" : "/trainer"} backLabel={isAdmin ? "Admin" : "Clients"} />
      <main className={styles.main}>
        <div className={styles.sectionHeader}>
          <div>
            <h1 className={styles.title}>Programme templates</h1>
            <p className={styles.subtitle}>
              {isAdmin
                ? "Every template. Templates you create are global — shared with all users and trainers."
                : "Start a client's programme from a global template or one of your own."}
            </p>
          </div>
          <Link href="/trainer/templates/new" className={styles.primaryButton}>
            + New template
          </Link>
        </div>

        {isAdmin && templates && (
          <div className={styles.templatePicker}>
            <span id="template-filter-label">Show</span>
            <Dropdown
              aria-labelledby="template-filter-label"
              value={filter}
              onChange={setFilter}
              options={[
                { value: ALL, label: "All templates" },
                { value: GLOBAL, label: "Global templates" },
                ...(trainers.length ? [{ label: "Trainer templates", options: trainers }] : []),
              ]}
            />
          </div>
        )}

        {error && <p className={styles.error}>{error}</p>}

        {!templates ? (
          !error && <p className={styles.empty}>Loading…</p>
        ) : (
          <>
            {showGlobals && (
              <section>
                <h2 className={`${styles.sectionTitle} ${styles.templateSection}`}>Global templates</h2>
                <p className={styles.sectionHint}>Shared with every user and trainer. Only admins can change them.</p>
                {globals.length === 0 ? (
                  <p className={styles.empty}>No global templates yet.</p>
                ) : (
                  <ul className={styles.list}>{globals.map(renderRow)}</ul>
                )}
              </section>
            )}

            {showTrainerOwned && (
              <section>
                <h2 className={`${styles.sectionTitle} ${styles.templateSection}`}>
                  {isAdmin ? "Trainer templates" : "Your templates"}
                </h2>
                <p className={styles.sectionHint}>
                  {isAdmin
                    ? "Private to the trainer who made them. Make one global to share it with everyone."
                    : "Only you can see these."}
                </p>
                {visibleTrainerOwned.length === 0 ? (
                  <p className={styles.empty}>
                    {isAdmin
                      ? "No trainer templates."
                      : "None yet — create one here, or use “Save as template” on any client's programme."}
                  </p>
                ) : (
                  <ul className={styles.list}>{visibleTrainerOwned.map(renderRow)}</ul>
                )}
              </section>
            )}
          </>
        )}
      </main>
      {confirmDialog}
    </>
  );
}
