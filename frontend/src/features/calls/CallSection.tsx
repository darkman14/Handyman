import { useState } from 'react';
import { View } from 'react-native';
import { formatPhone } from '@/features/auth/phone';
import { firstName, fill } from '@/features/requests/requestUtils';
import { en } from '@/i18n/en';
import { dial } from '@/lib/dial';
import { LinkButton, Text, useTheme } from '@/ui';

/** US-0081/0082: the phone number (selectable text) and a "Call <first name>" button that opens the dialer. */
export function CallSection({ name, phone }: { name: string; phone: string }) {
  const { spacing } = useTheme();
  const [failed, setFailed] = useState(false);
  const pretty = formatPhone(phone);
  const first = firstName(name);
  return (
    <View style={{ gap: spacing.sm }}>
      <Text selectable>{pretty}</Text>
      <LinkButton
        href={`tel:${phone}`}
        title={fill(en.calls.call, { name: first })}
        accessibilityLabel={fill(en.calls.callLabel, { name: first, phone: pretty })}
        onPress={() => {
          setFailed(false);
          void dial(phone).then((ok) => setFailed(!ok));
        }}
      />
      {failed ? <Text role="alert" tone="danger">{fill(en.calls.failed, { phone: pretty })}</Text> : null}
    </View>
  );
}
