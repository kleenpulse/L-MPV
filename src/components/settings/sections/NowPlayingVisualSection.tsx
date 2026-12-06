/**
 * Settings → Appearance → Now Playing visualizers: which visualizer runs
 * under the song's title and which behind the whole view. The choices live
 * in the visualizer registry (player/nowplaying/visualizers) and take effect
 * at once in the player window.
 */
import { AudioLines, Layers, RotateCcw } from "lucide-react";
import { getEffectiveLocale } from "../../../i18n";
import { useTranslation } from "../../../i18n/LanguageContext";
import { nowPlayingText } from "../../../utils/nowPlayingText";
import { DEFAULT_CHOICE, OFF, setVisualChoice, useVisualChoiceId, visualizersFor } from "../../player/nowplaying/visualizers";
import type { Placement } from "../../player/nowplaying/visualizers/types";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { AccordionSection } from "../components/AccordionSection";
import { SettingsIcon } from "../components/SettingsIcon";
import { optionBlockHeaderStyle, optionBlockTitleStyle, optionBlockTitleTextStyle, optionCardStyle } from "../components/optionCardStyles";

function ChoiceCard({ placement, icon, title, hint }: { placement: Placement; icon: React.ReactNode; title: string; hint: string }) {
  useTranslation();
  const t = nowPlayingText();
  const chosen = useVisualChoiceId(placement);
  const lang = getEffectiveLocale() === "ru" ? "ru" : "en";
  const isDefault = chosen === DEFAULT_CHOICE[placement];
  return (
    <div style={optionCardStyle} className="option-card">
      <div style={optionBlockHeaderStyle}>
        <div style={optionBlockTitleStyle}>
          <SettingsIcon>{icon}</SettingsIcon>
          <span style={optionBlockTitleTextStyle}>{title}</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <button
            type="button"
            onClick={() => setVisualChoice(placement, DEFAULT_CHOICE[placement])}
            className="ui-reset-btn"
            data-reset-hidden={isDefault}
            disabled={isDefault}
            tabIndex={isDefault ? -1 : 0}
            aria-label={t.reset}
          >
            <RotateCcw size={16} />
          </button>
          <Select value={chosen} onValueChange={(id) => setVisualChoice(placement, id)}>
            <SelectTrigger size="sm" aria-label={title}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {visualizersFor(placement).map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.label[lang]}
                </SelectItem>
              ))}
              <SelectItem value={OFF}>{t.off}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <span className="t-label-xs" style={{ fontWeight: 400, lineHeight: 1.45 }}>
        {hint}
      </span>
    </div>
  );
}

export function NowPlayingVisualSection({ isOpen, onToggle }: { isOpen: boolean; onToggle: () => void }) {
  useTranslation();
  const t = nowPlayingText();
  return (
    <AccordionSection isOpen={isOpen} onToggle={onToggle} icon={<AudioLines size={18} />} title={t.visualsSection}>
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-4)" }}>
        <span className="t-label-xs" style={{ fontWeight: 400, lineHeight: 1.45 }}>
          {t.visualsHint}
        </span>
        <ChoiceCard placement="strip" icon={<AudioLines size={14} className="t-accent" />} title={t.strip} hint={t.stripHint} />
        <ChoiceCard placement="backdrop" icon={<Layers size={14} className="t-accent" />} title={t.backdrop} hint={t.backdropHint} />
      </div>
    </AccordionSection>
  );
}
