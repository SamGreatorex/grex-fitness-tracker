"use client";

import { useEffect, useState } from "react";
import { api } from "../lib/apiClient";
import { useAuth } from "./AuthProvider";
import Dropdown from "./Dropdown";
import { isGlobalTemplate } from "../lib/templateScope";
import styles from "./TemplatePicker.module.css";

// Loads the templates the signed-in user may use (global ones for
// everyone, plus a trainer's own) and returns { templates, template,
// picker }: `picker` is the "Start from a template" dropdown (null when
// there are none), and `template` the picked one, or undefined for blank.
// Picking prefills the builder with a copy; the new programme doesn't stay
// linked to the template.
export function useTemplatePicker() {
  const { userId } = useAuth();
  const [templates, setTemplates] = useState([]);
  const [templateId, setTemplateId] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const { programs } = await api.get("/api/programs", { scope: "templates" });
        setTemplates(programs);
      } catch {
        // No templates to offer — building from scratch still works.
      }
    })();
  }, []);

  const choose = (nextId) => {
    if (templateId !== nextId && !window.confirm("Replace what's in the form with this template?")) return;
    setTemplateId(nextId);
  };

  const toOption = (t) => ({
    value: t.programId,
    label: `${t.name} · ${t.days.length} days/week · ${t.durationWeeks} weeks`,
  });
  const globals = templates.filter(isGlobalTemplate);
  const others = templates.filter((t) => !isGlobalTemplate(t));
  const othersLabel = others.every((t) => t.createdBy === userId) ? "Your templates" : "Trainer templates";
  const groups = [
    globals.length && { label: "Global templates", options: globals.map(toOption) },
    others.length && { label: othersLabel, options: others.map(toOption) },
  ].filter(Boolean);

  const picker =
    templates.length > 0 ? (
      <div className={styles.picker}>
        <span id="template-picker-label">Start from a template</span>
        <Dropdown
          aria-labelledby="template-picker-label"
          value={templateId}
          onChange={choose}
          options={[{ value: "", label: "Blank programme" }, ...groups]}
        />
      </div>
    ) : null;

  return { templateId, template: templates.find((t) => t.programId === templateId), picker };
}
