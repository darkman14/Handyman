// Platform implementations: dial.native.ts (opens the phone's dialer) and dial.web.ts (a tel: link).
/** Opens the dialer with the number. Resolves false when the device can't place calls. */
export function dial(phone: string): Promise<boolean>;
