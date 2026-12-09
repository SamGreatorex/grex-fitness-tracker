"use client";

import AppHeader from "../../../../components/AppHeader";
import ProgrammeBuilder from "../../../../components/ProgrammeBuilder";
import { useAuth } from "../../../../components/AuthProvider";
import { ROLES } from "../../../../lib/profile";
import styles from "../../page.module.css";

export default function NewTemplatePage() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === ROLES.ADMIN;
  return (
    <>
      <AppHeader backHref="/trainer/templates" backLabel="Templates" />
      <main className={styles.main}>
        <h1 className={styles.title}>{isAdmin ? "New global template" : "New template"}</h1>
        <p className={styles.subtitle}>
          {isAdmin
            ? "Shared with every user and trainer to start programmes from."
            : "Only you can see it — use it to start your clients' programmes."}
        </p>
        <ProgrammeBuilder isTemplate backHref="/trainer/templates" />
      </main>
    </>
  );
}
