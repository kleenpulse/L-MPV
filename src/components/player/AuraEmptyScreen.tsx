import "../../styles/player/aura-empty.css";
import { APP_NAME } from "../../utils/auraName";

/**
 * What the window shows with nothing open: the name over a soft halo in the
 * accent colour. Decorative, like the screen it replaces: the window title
 * already names the app.
 */
export function AuraEmptyScreen() {
  return (
    <div className="empty-screen aura-empty" aria-hidden="true">
      <div className="aura-empty__halo" />
      <span className="aura-empty__name">{APP_NAME}</span>
    </div>
  );
}
