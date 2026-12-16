// Platform implementations: pickPhotos.native.ts (library + camera) and pickPhotos.web.ts (file picker).
export type PickedPhoto = { uri: string; contentType: string; sizeBytes: number };
export type PickSource = 'library' | 'camera';
/** `denied`: the person refused camera access (native only). */
export type PickResult = { photos: PickedPhoto[]; denied: boolean };
/** Whether this platform can take a photo with the camera. */
export const canTakePhoto: boolean;
/** Lets the person pick up to `limit` photos; every photo comes back shrunk to 2000 px on its long side. */
export function pickPhotos(source: PickSource, limit: number): Promise<PickResult>;
