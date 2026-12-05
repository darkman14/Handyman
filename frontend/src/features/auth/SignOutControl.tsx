import { useState } from 'react';
import { en } from '@/i18n/en';
import { Button, ConfirmDialog } from '@/ui';
import { useAuth } from './AuthProvider';

/** "Sign out" button with its confirm dialog; shared by home, profile and onboarding. */
export function SignOutControl() {
  const { signOut } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const confirm = async () => {
    setConfirming(false);
    await signOut();
  };
  return (
    <>
      <Button variant="secondary" title={en.home.signOut} onPress={() => setConfirming(true)} />
      <ConfirmDialog
        visible={confirming}
        title={en.home.signOutTitle}
        confirmLabel={en.home.signOut}
        cancelLabel={en.home.cancel}
        onConfirm={confirm}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
