import { useApp } from "../app-context";
import { ProjectContent } from "./project";

/** The Inbox is the account's inbox project, shown at the root of its tab. */
export function InboxScreen() {
  const app = useApp();
  return <ProjectContent id={app.me.inboxProjectId} />;
}
