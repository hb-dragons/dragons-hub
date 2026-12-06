import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import useSWR from "swr";
import { getNativeTeamColor } from "@dragons/shared";
import { SheetScreen } from "@/components/sheets/SheetScreen";
import { Icon } from "@/components/ui/Icon";
import { useTeamFilter } from "@/hooks/useTeamFilter";
import { useTheme } from "@/hooks/useTheme";
import { publicApi } from "@/lib/api";
import { haptics } from "@/lib/haptics";
import { i18n } from "@/lib/i18n";
import { dismissModal } from "@/lib/nav/dismiss-modal";
import { pairs, teamOptions, toggleTeam } from "@/lib/schedule/team-filter";

/**
 * The Spielplan's team filter sheet. Tiles toggle and the sheet stays open, so
 * a parent can pick two squads in one visit; the list behind follows each tap
 * because both read the selection from `useTeamFilter`. "Alle Teams" clears
 * it. Done, the grabber and a swipe all close the sheet — there is nothing to
 * confirm or discard, the selection is already applied.
 */
export default function TeamFilterSheet() {
  const router = useRouter();
  const { colors, spacing, radius, textStyles, isDark, fontFamilies } = useTheme();
  const { selection, setSelection } = useTeamFilter();
  // Same key as the Teams tab, so the sheet usually opens from cache.
  const { data } = useSWR("teams:all", () => publicApi.getTeams());
  const options = teamOptions(data ?? []);

  const tile = (opts: {
    key: string;
    label: string;
    dot: string;
    selected: boolean;
    onPress: () => void;
  }) => (
    <Pressable
      key={opts.key}
      accessibilityRole="checkbox"
      accessibilityLabel={opts.label}
      accessibilityState={{ checked: opts.selected }}
      onPress={() => {
        haptics.selection();
        opts.onPress();
      }}
      style={{
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.sm,
        minHeight: 48,
        paddingHorizontal: spacing.md,
        borderRadius: radius.md,
        borderWidth: 2,
        borderColor: opts.selected ? colors.primary : "transparent",
        backgroundColor: colors.surfaceLowest,
      }}
    >
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: opts.dot }} />
      <Text
        numberOfLines={1}
        style={{
          flex: 1,
          fontSize: 16,
          fontFamily: opts.selected ? fontFamilies.display : fontFamilies.bodyMedium,
          color: colors.foreground,
        }}
      >
        {opts.label}
      </Text>
      {opts.selected ? <Icon name="check" size={14} color={colors.primary} /> : null}
    </Pressable>
  );

  const row = (key: string, tiles: ReactNode, padded = false) => (
    <View key={key} style={{ flexDirection: "row", gap: spacing.sm }}>
      {tiles}
      {padded ? <View style={{ flex: 1 }} /> : null}
    </View>
  );

  return (
    <SheetScreen title={i18n.t("schedule.chooseTeams")} testID="team-filter-sheet">
      {/* Explicit rows of two, so both tiles in a row are exactly half width. */}
      <View style={{ gap: spacing.sm }}>
        {row("all", tile({
          key: "all",
          label: i18n.t("schedule.allTeams"),
          dot: colors.border,
          selected: selection.length === 0,
          onPress: () => setSelection([]),
        }))}
        {pairs(options).map((pair) =>
          row(
            String(pair[0]!.apiId),
            pair.map((option) =>
              tile({
                key: String(option.apiId),
                label: option.name,
                dot: getNativeTeamColor(option.badgeColor, option.name, isDark).name,
                selected: selection.includes(option.apiId),
                onPress: () => setSelection(toggleTeam(selection, option.apiId)),
              }),
            ),
            // An odd squad out keeps its half width instead of stretching.
            pair.length === 1,
          ),
        )}
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={() => dismissModal(router)}
        style={{
          backgroundColor: colors.primary,
          borderRadius: radius.md,
          paddingVertical: spacing.md,
          alignItems: "center",
          minHeight: 48,
        }}
      >
        <Text style={[textStyles.button, { color: colors.primaryForeground }]}>
          {i18n.t("common.done")}
        </Text>
      </Pressable>
    </SheetScreen>
  );
}
