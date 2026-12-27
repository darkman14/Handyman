// Platform implementations: LinkButton.native.tsx (a Button that runs onPress) and LinkButton.web.tsx (a real <a href>).
export type LinkButtonProps = {
  title: string;
  /** Web: the link target (e.g. "tel:+381..."). Native: unused, onPress opens it. */
  href: string;
  /** Native only: runs on press (the web anchor navigates by itself). */
  onPress: () => void;
  accessibilityLabel?: string;
  variant?: 'primary' | 'secondary';
};
export function LinkButton(props: LinkButtonProps): JSX.Element;
