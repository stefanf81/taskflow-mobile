import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { colors } from '../../theme/colors';

interface ConfirmCheckboxProps {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

/** The explicit "yes, cancel these bookings" of a schedule change or a time off. */
export const ConfirmCheckbox: React.FC<ConfirmCheckboxProps> = ({
  label,
  checked,
  disabled = false,
  onChange,
}) => (
  <TouchableOpacity
    style={styles.row}
    accessibilityRole="checkbox"
    accessibilityState={{ checked, disabled }}
    disabled={disabled}
    onPress={() => onChange(!checked)}
  >
    <View style={[styles.box, checked && styles.boxOn]} />
    <Text style={styles.label}>{label}</Text>
  </TouchableOpacity>
);

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
  },
  box: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.gold.main,
  },
  boxOn: {
    backgroundColor: colors.gold.main,
  },
  label: {
    color: colors.text.primary,
    fontSize: 12,
  },
});
