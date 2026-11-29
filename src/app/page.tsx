import { App } from "@/client/app";

/**
 * The whole planner runs in the browser from data saved on the device, so
 * this page is static: it loads with no signal (the service worker keeps a
 * copy), and sign-in is checked by the sync API rather than here.
 */
export default function Home() {
  return <App />;
}
