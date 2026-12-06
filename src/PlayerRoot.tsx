import App from "./App";
import { PlayerStateProvider } from "./contexts/PlayerStateContext";
import { LanguageProvider } from "./i18n/LanguageContext";
import { PlayerMotionProvider } from "./components/motion/PlayerMotionProvider";
import { PressPhysics } from "./components/motion/pressPhysics";

/** Keep playback state and controls out of the independent MediaInfo window. */
export default function PlayerRoot() {
  return (
    <LanguageProvider>
      <PlayerStateProvider>
        <PlayerMotionProvider>
          <App />
          <PressPhysics />
        </PlayerMotionProvider>
      </PlayerStateProvider>
    </LanguageProvider>
  );
}
