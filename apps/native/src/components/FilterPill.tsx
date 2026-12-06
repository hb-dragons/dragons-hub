import { Pressable, Text } from "react-native";
import { useTheme } from "@/hooks/useTheme";
import { haptics } from "@/lib/haptics";
import { filterPillA11y } from "@/lib/ui/a11y";
import type { IconName } from "@/lib/ui/icons";
import { Icon } from "@/components/ui/Icon";

interface FilterPillProps {
  label: string;
  active: boolean;
  onPress: () => void;
  /** Drawn after the label, e.g. `expand` on a pill that opens a list. */
  icon?: IconName;
}

export function FilterPill({ label, active, onPress, icon }: FilterPillProps) {
  const { colors, radius, textStyles, spacing } = useTheme();
  const tint = active ? colors.primaryForeground : colors.mutedForeground;

  return (
    <Pressable
      {...filterPillA11y(label, active)}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.xs,
        // A long label (two squad names) shrinks and truncates instead of
        // pushing whatever shares the row off the screen.
        flexShrink: 1,
        backgroundColor: active ? colors.primary : colors.surfaceHigh,
        borderRadius: radius.pill,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        marginRight: spacing.sm,
      }}
    >
      <Text numberOfLines={1} style={[textStyles.label, { color: tint, flexShrink: 1 }]}>
        {label}
      </Text>
      {icon ? <Icon name={icon} size={10} color={tint} /> : null}
    </Pressable>
  );
}
