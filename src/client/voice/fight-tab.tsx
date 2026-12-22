import { useTexts } from "../language";
import { ListSection } from "./parts";
import type { TabProps } from "./tabs";

export function FightTab({ character }: TabProps) {
  const t = useTexts().voice;
  return (
    <ListSection title={t.tabs.fight} titleHidden cards={["weapon", "armor", "helmet"]}>
      {character.weapons.length === 0 && <p style={{ margin: 0 }}>{t.noWeapons}</p>}
    </ListSection>
  );
}
