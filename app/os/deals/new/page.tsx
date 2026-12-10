import { redirect } from "next/navigation";

// New deal is a modal on the board now; keep this URL for old links.
export default function NewDealPage() {
  redirect("/os?new=1");
}
