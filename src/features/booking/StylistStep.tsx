import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Button } from '../../components/common/Button';
import { colors } from '../../theme/colors';
import { StepNavigation } from './StepNavigation';
import { wizardStyles } from './wizardStyles';

interface StylistStepProps {
  /** The No-Preference sentinel first, then the live roster. */
  barberNames: readonly string[];
  /** The roster is loading, or failed with nothing to show: "No Preference" still works. */
  rosterLoading: boolean;
  rosterFailed: boolean;
  onRetryRoster: () => void;
  selectedBarber: string;
  onSelectBarber: (barberName: string) => void;
  onBack: () => void;
  onContinue: () => void;
}

/** Step 2: pick a barber or "No Preference". */
export const StylistStep: React.FC<StylistStepProps> = ({
  barberNames,
  rosterLoading,
  rosterFailed,
  onRetryRoster,
  selectedBarber,
  onSelectBarber,
  onBack,
  onContinue,
}) => (
  <View>
    <Text style={wizardStyles.stepTitle}>2. Choose Your Stylist</Text>

    <Text style={wizardStyles.label}>Select Barber</Text>
    {rosterFailed ? (
      <View style={styles.rosterNotice} accessible accessibilityRole="alert">
        <Text style={styles.rosterError}>
          Could not load the barber directory. You can still choose "No Preference".
        </Text>
        <Button title="Retry" variant="secondary" size="sm" onPress={onRetryRoster} style={styles.retry} />
      </View>
    ) : (
      rosterLoading && (
        <Text style={styles.rosterStatus}>Loading stylists… You can still choose "No Preference".</Text>
      )
    )}
    {barberNames.map((b) => {
      const isSel = selectedBarber === b;
      return (
        <TouchableOpacity
          key={b}
          style={[wizardStyles.optionCard, isSel && wizardStyles.optionSelected]}
          onPress={() => onSelectBarber(b)}
          accessibilityRole="button"
          accessibilityState={{ selected: isSel }}
        >
          <Ionicons
            name="person"
            size={20}
            color={isSel ? colors.gold.main : colors.text.muted}
            style={styles.barberIcon}
          />
          <Text style={[wizardStyles.optionTitle, styles.barberName]}>{b}</Text>
          {isSel && <Ionicons name="checkmark-circle" size={20} color={colors.gold.main} />}
        </TouchableOpacity>
      );
    })}

    <StepNavigation onBack={onBack} onNext={onContinue} />
  </View>
);

const styles = StyleSheet.create({
  rosterNotice: {
    alignItems: 'center',
    marginBottom: 12,
  },
  rosterError: {
    color: colors.status.denied,
    fontSize: 12,
    textAlign: 'center',
  },
  rosterStatus: {
    color: colors.text.muted,
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 12,
  },
  retry: {
    marginTop: 8,
  },
  barberIcon: {
    marginRight: 10,
  },
  barberName: {
    flex: 1,
  },
});
