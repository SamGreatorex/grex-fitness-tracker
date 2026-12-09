// Who a programme template is shared with (see src/lib/programs.js). Safe to
// import from client components.
//  - "global": shared with every user and trainer; only admins change it.
//  - "trainer": a PT's own, seen only by them (and admins).
// Templates saved before scopes existed have none, and read as "trainer".
export const TEMPLATE_SCOPES = { GLOBAL: "global", TRAINER: "trainer" };

export function isGlobalTemplate(program) {
  return !!program?.isTemplate && program.templateScope === TEMPLATE_SCOPES.GLOBAL;
}
