import React, { useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { ErrorMessage } from '../../components/common/ErrorMessage';
import { Input } from '../../components/common/Input';
import { colors } from '../../theme/colors';
import { getApiErrorMessage } from '../../utils/errors';
import {
  useResendVerificationCode,
  useVerificationRecheck,
  useVerifyEmail,
} from './useEmailVerification';

/**
 * Customer portal: shown instead of the bookings until the account has proven its e-mail address.
 * Bookings are found by that address, so the server keeps them back until the 6-digit code from
 * the registration e-mail is entered here (taskflow-enterprise ADR-025).
 */
export const EmailVerification: React.FC<{ username: string | null }> = ({ username }) => {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { mutate: verifyEmail, isPending: verifying } = useVerifyEmail();
  const { mutate: resendCode, isPending: resending } = useResendVerificationCode();
  // `isPending` lags a render behind the tap, and a second tap would spend another of the five
  // guesses a code allows.
  const inFlight = useRef(false);
  const busy = verifying || resending;
  useVerificationRecheck();

  const start = (): boolean => {
    if (inFlight.current) return false;
    inFlight.current = true;
    setError(null);
    setNotice(null);
    return true;
  };

  const handleVerify = () => {
    if (!start()) return;
    verifyEmail(code, {
      onError: (err) =>
        setError(getApiErrorMessage(err, 'The code could not be checked. Please try again.')),
      onSettled: () => {
        inFlight.current = false;
      },
    });
  };

  const handleResend = () => {
    if (!start()) return;
    resendCode(undefined, {
      onSuccess: () => {
        setCode('');
        setNotice('A new code is on its way. It replaces the previous one.');
      },
      onError: (err) =>
        setError(getApiErrorMessage(err, 'A new code could not be sent. Please try again.')),
      onSettled: () => {
        inFlight.current = false;
      },
    });
  };

  return (
    // `handled`: a tap on a button works at once instead of only closing the keyboard.
    <ScrollView keyboardShouldPersistTaps="handled">
      <Card variant="goldBorder">
        <Text style={styles.title} accessibilityRole="header">
          Confirm your email address
        </Text>
        <Text style={styles.text}>
          To see and manage the bookings made with{' '}
          <Text style={styles.address}>{username ?? 'your email'}</Text>, enter the 6-digit code from
          our email. No code yet, or is it more than 15 minutes old? Choose “Send a new code”.
        </Text>

        <ErrorMessage message={error ?? ''} />
        {notice ? (
          <View style={styles.notice} accessible accessibilityLiveRegion="polite">
            <Ionicons name="checkmark-circle-outline" size={18} color={colors.status.approved} />
            <Text style={styles.noticeText}>{notice}</Text>
          </View>
        ) : null}

        <Input
          label="Verification code"
          testID="verification-code-input"
          value={code}
          onChangeText={setCode}
          onSubmitEditing={handleVerify}
          editable={!busy}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          maxLength={6}
          style={styles.code}
        />
        <Button
          title="Confirm"
          testID="verification-submit-btn"
          loading={verifying}
          disabled={busy}
          onPress={handleVerify}
        />
        <Button
          title="Send a new code"
          testID="verification-resend-btn"
          variant="secondary"
          loading={resending}
          disabled={busy}
          onPress={handleResend}
          style={styles.resend}
        />
      </Card>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  title: {
    color: colors.text.primary,
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 6,
  },
  text: {
    color: colors.text.secondary,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 16,
  },
  address: {
    color: colors.text.primary,
    fontWeight: '700',
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  noticeText: {
    color: colors.status.approved,
    fontSize: 13,
    flex: 1,
    marginLeft: 8,
  },
  code: {
    letterSpacing: 6,
  },
  resend: {
    marginTop: 12,
  },
});
