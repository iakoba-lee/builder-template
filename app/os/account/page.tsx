import { redirect } from "next/navigation";

// Account moved into Settings so password and identity live in one place.
export default function OsAccountPage() {
  redirect("/os/settings");
}
