import { useState } from 'react';
import { useAuth } from '@/features/auth/AuthProvider';
import { en } from '@/i18n/en';
import { Button, Card, ChoiceCard, ConfirmDialog, Screen, Text } from '@/ui';

type Role = 'client' | 'worker';

/** Step 1 of onboarding. Choosing a role saves nothing; the profile is created by the next steps. */
export function OnboardingScreen() {
  const { signOut } = useAuth();
  const [role, setRole] = useState<Role | null>(null);
  const [confirming, setConfirming] = useState(false);

  const confirm = async () => {
    setConfirming(false);
    await signOut();
  };

  return (
    <Screen>
      {role === null ? (
        <>
          <Card>
            <Text variant="title" role="header">{en.onboarding.title}</Text>
            <Text variant="heading">{en.onboarding.question}</Text>
            <ChoiceCard title={en.onboarding.client} description={en.onboarding.clientHint} onPress={() => setRole('client')} />
            <ChoiceCard title={en.onboarding.worker} description={en.onboarding.workerHint} onPress={() => setRole('worker')} />
            <Text muted>{en.onboarding.permanent}</Text>
          </Card>
        </>
      ) : (
        <Card>
          <Text variant="title" role="header">{en.onboarding.title}</Text>
          <Text>{role === 'client' ? en.onboarding.clientStep : en.onboarding.workerStep}</Text>
          <Button variant="secondary" title={en.onboarding.back} onPress={() => setRole(null)} />
        </Card>
      )}
      <Button variant="secondary" title={en.home.signOut} onPress={() => setConfirming(true)} />
      <ConfirmDialog
        visible={confirming}
        title={en.home.signOutTitle}
        confirmLabel={en.home.signOut}
        cancelLabel={en.home.cancel}
        onConfirm={confirm}
        onCancel={() => setConfirming(false)}
      />
    </Screen>
  );
}
