import { notFound } from "next/navigation";
import TicketLab from "./ticket-lab";

export const metadata = { title: "Ticket lab (dev)" };

/** Local-only page to try the ticket engine. Not available in production builds. */
export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <TicketLab />;
}
