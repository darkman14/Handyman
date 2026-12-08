import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { SignOutControl } from '@/features/auth/SignOutControl';
import { formatPhone } from '@/features/auth/phone';
import { useAreas } from '@/features/areas/useAreas';
import { useMe, type Me } from '@/features/me/useMe';
import { en } from '@/i18n/en';
import { Banner, Button, Card, LoadingScreen, Screen, Text, useTheme } from '@/ui';
import { groupByMunicipality } from './profileUtils';
import { PROFILE_EDIT, PROFILE_WORK } from './routes';

const ROLES: Record<string, string> = {
  client: en.profile.roleClient,
  worker: en.profile.roleWorker,
  admin: en.profile.roleAdmin,
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  const { spacing } = useTheme();
  return (
    <View style={{ gap: spacing.xs }}>
      <Text muted>{label}</Text>
      {children}
    </View>
  );
}

/** One municipality: "All of X" when every neighborhood is covered (checked against the full list), else the names. */
function Coverage({ group }: { group: ReturnType<typeof groupByMunicipality>[number] }) {
  const { spacing } = useTheme();
  const all = useAreas(group.id);
  const covered = new Set(group.areas.map((a) => Number(a.id)));
  const full = !!all.data && all.data.length > 0 && all.data.every((a) => covered.has(a.id));
  if (full) return <Text>{en.onboarding.allOf.replace('{name}', group.name)}</Text>;
  return (
    <View style={{ gap: spacing.xs }}>
      <Text variant="label">{group.name}</Text>
      {group.areas.map((a) => <Text key={a.id}>{a.name}</Text>)}
    </View>
  );
}

function WorkerDetails({ worker }: { worker: NonNullable<Me['worker']> }) {
  const { spacing } = useTheme();
  return (
    <>
      <Field label={en.profile.about}>
        <Text>{worker.bio?.trim() ? worker.bio : en.profile.noBio}</Text>
      </Field>
      <Field label={en.profile.trades}>
        {worker.trades.length ? worker.trades.map((t) => <Text key={String(t.id)}>{t.name}</Text>) : <Text muted>{en.profile.noTrades}</Text>}
      </Field>
      <Field label={en.profile.where}>
        {worker.areas.length ? (
          <View style={{ gap: spacing.sm }}>
            {groupByMunicipality(worker.areas).map((g) => <Coverage key={g.id} group={g} />)}
          </View>
        ) : (
          <Text muted>{en.profile.noAreas}</Text>
        )}
      </Field>
      <Field label={en.profile.status}>
        <Text>{worker.approved ? en.profile.approved : en.profile.pending}</Text>
      </Field>
    </>
  );
}

/** The signed-in user's own profile, with edit entry points (name and bio for all; trades and coverage for workers). */
export function ProfileScreen() {
  const router = useRouter();
  const { saved } = useLocalSearchParams<{ saved?: string }>();
  const me = useMe();
  // One-shot: remember the confirmation, then drop the param so a reload or a shared link does not repeat it.
  const [showSaved, setShowSaved] = useState(false);
  useEffect(() => {
    if (saved !== '1') return;
    setShowSaved(true);
    router.setParams({ saved: undefined } as never);
  }, [saved, router]);

  if (me.isPending) return <LoadingScreen label={en.profile.loading} />;

  return (
    <Screen>
      <Card>
        <Text variant="title" role="header">{en.profile.title}</Text>
        {showSaved && me.data ? <Banner message={en.profile.saved} /> : null}
        {me.isError || !me.data ? (
          <>
            <Text role="alert">{en.profile.error}</Text>
            <Button title={en.profile.retry} onPress={() => void me.refetch()} loading={me.isFetching} />
          </>
        ) : (
          <>
            <Field label={en.profile.name}><Text>{me.data.name}</Text></Field>
            <Field label={en.profile.phone}><Text>{formatPhone(me.data.phone)}</Text></Field>
            <Field label={en.profile.role}><Text>{ROLES[me.data.role] ?? me.data.role}</Text></Field>
            {me.data.worker ? <WorkerDetails worker={me.data.worker} /> : null}
            <Button title={en.profile.editProfile} onPress={() => router.push(PROFILE_EDIT)} />
            {me.data.role === 'worker' && me.data.worker ? (
              <Button variant="secondary" title={en.profile.changeWork} onPress={() => router.push(PROFILE_WORK)} />
            ) : null}
          </>
        )}
      </Card>
      <Button variant="secondary" title={en.profile.back} onPress={() => router.replace('/home')} />
      <SignOutControl />
    </Screen>
  );
}
