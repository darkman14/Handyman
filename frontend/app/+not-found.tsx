import { Redirect } from 'expo-router';

/** Unknown URL: send the user to /home, where the auth gate routes by session and profile. */
export default function NotFound() {
  return <Redirect href="/home" />;
}
