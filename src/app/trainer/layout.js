import RoleGate from "../../components/RoleGate";
import { ROLES } from "../../lib/profile";
import TrainerPlanGate from "./TrainerPlanGate";

const TRAINER_ROLES = [ROLES.PT, ROLES.ADMIN];

// Trainer mode — PTs on a live trainer plan, and admins.
export default function TrainerLayout({ children }) {
  return (
    <RoleGate roles={TRAINER_ROLES}>
      <TrainerPlanGate>{children}</TrainerPlanGate>
    </RoleGate>
  );
}
